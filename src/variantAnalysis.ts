import * as path from 'node:path';
import { ShaderPassContext } from './passContexts';
import {analyzePreprocessor, unknownMacro, type PreprocessorObserver} from './preprocessor';
import { Segment, withoutComments } from './shader';
import {isRendererPragma, type RendererPragma} from './shaderRenderer';
import { isCompilerVariantMacro, resolvesVariantMacro, type HlslHalfType, VariantEnvironment, variantEnvironmentMacros } from './variantEnvironment';

export interface VariantSource {
    file: string;
    includedFrom?: {source: VariantSource; offset: number};
    originalText: string;
    pragmas: boolean;
    segments: Segment[];
    computedIncludes: {start: number; end: number; target: string}[];
    inactive: {start: number; end: number}[];
    inactiveDirectives: number[];
    nestedInactiveDirectives: number[];
    uncertain: {start: number; end: number}[];
    macroStates?: ReadonlyArray<{start: number; macros?: ReadonlyMap<string, string>}>;
    cursorMacros?: ReadonlyMap<string, string>;
}

export interface VariantAnalysis {
    active?: VariantSource;
    halfType?: HlslHalfType;
    sources: VariantSource[];
    macroNames: ReadonlySet<string>;
    rendererPragmas: RendererPragma[];
    complete: boolean;
}

export function inactiveVariantDirectives(analysis: VariantAnalysis) {
    if (!analysis.complete || !analysis.active) return [];
    const matching = analysis.sources.filter(source => source.file === analysis.active?.file);
    const inactive = matching.map(source => new Set([...source.inactiveDirectives, ...source.nestedInactiveDirectives]));
    const candidates = new Set(matching.flatMap(source => source.inactiveDirectives));
    return [...candidates].filter(offset => inactive.every(offsets => offsets.has(offset)));
}

export async function analyzeVariant(
    pass: ShaderPassContext,
    queryFile: string,
    offset: number,
    initial: ReadonlyMap<string, string>,
    read: (file: string) => Promise<string | undefined>,
    resolve: (file: string, specifier: string) => Promise<string | undefined>,
    cancelled: () => boolean,
    environment: VariantEnvironment = {},
    prelude: readonly string[] = [],
    legacyOrdinaryPragmas?: (file: string) => boolean,
    observe?: (source: VariantSource, segment: Segment, ...args: Parameters<PreprocessorObserver>) => void,
    trackMacroStates = false,
): Promise<VariantAnalysis> {
    const sources: VariantSource[] = [];
    const macroNames = new Set<string>();
    const rendererPragmas: RendererPragma[] = [];
    const root = path.normalize(pass.file);
    const query = path.normalize(queryFile);
    const stack = new Set<string>();
    const textCache = new Map<string, string>();
    let active: VariantSource | undefined;
    let remainingIncludes = 512;
    let remainingMacroEntries = 65536;
    let complete = true;

    async function visit(file: string, originalText: string, segments: Segment[], initialMacros: ReadonlyMap<string, string>, pragmas: boolean,
        includedFrom?: VariantSource['includedFrom']) {
        if (cancelled()) return initialMacros;
        stack.add(file);
        const result: VariantSource = {
            file, includedFrom, originalText, pragmas, segments: [], computedIncludes: [], inactive: [], inactiveDirectives: [], nestedInactiveDirectives: [], uncertain: []
        };
        sources.push(result);
        if (file === query && !active) active = result;
        let macros = initialMacros;
        const macroStates: NonNullable<VariantSource['macroStates']>[number][] = [];
        // The language services place the program first, but its inherited
        // shared blocks are compiled before the program.
        const [program, ...shared] = segments;
        for (const segment of [...shared, program]) {
            if (cancelled()) break;
            const capture = result === active && segment.offset <= offset && offset <= segment.offset + segment.text.length
                ? offset - segment.offset : undefined;
            const known = new Map(macros);
            // Leave compiler macros that are outside the selected context unknown.
            for (const symbol of segment.text.matchAll(/\b(?:SHADER|UNITY)_\w+/g)) {
                const name = symbol[0];
                if (isCompilerVariantMacro(name) && !known.has(name) && !resolvesVariantMacro(name, environment))
                    known.set(name, unknownMacro);
            }
            const parsed = await analyzePreprocessor(segment.text, known, async (specifier, includeOffset, includeMacros, includePragmas, computed) => {
                if (cancelled() || remainingIncludes <= 0 || stack.size >= 64) return;
                const resolved = await resolve(file, specifier);
                if (!resolved) return;
                const target = path.normalize(resolved);
                if (stack.has(target)) return;
                remainingIncludes--;
                const text = textCache.get(target) ?? await read(target);
                if (text === undefined) return;
                textCache.set(target, text);
                if (computed) result.computedIncludes.push({start: segment.offset + computed.start,
                    end: segment.offset + computed.end, target});
                const forwardsPragmas = includePragmas || legacyOrdinaryPragmas?.(target) === true;
                return visit(target, text, [{text, offset: 0}], includeMacros, pragmas && forwardsPragmas,
                    {source: result, offset: segment.offset + includeOffset});
            }, capture, pragmas ? (text, possible) => {
                if (isRendererPragma(text)) rendererPragmas.push({text, possible});
            } : undefined, false, observe ? (line, macros) => observe(result, segment, line, macros) : undefined,
                trackMacroStates && remainingMacroEntries > 0);
            macroStates.push({start: segment.offset});
            for (const state of parsed.macroStates) {
                remainingMacroEntries -= state.macros.size + 1;
                macroStates.push({start: state.start + segment.offset, macros: state.macros});
            }
            macros = parsed.macros;
            complete &&= parsed.complete;
            for (const name of parsed.macroNames) macroNames.add(name);
            if (parsed.macrosAtOffset) result.cursorMacros = parsed.macrosAtOffset;
            const evaluated = {text: withoutComments(parsed.text), offset: segment.offset};
            if (segment === program) result.segments.unshift(evaluated);
            else result.segments.push(evaluated);
            for (const range of parsed.inactive) {
                result.inactive.push({start: segment.offset + range.start, end: segment.offset + range.end});
            }
            for (const directive of parsed.inactiveDirectives) result.inactiveDirectives.push(segment.offset + directive);
            for (const directive of parsed.nestedInactiveDirectives)
                result.nestedInactiveDirectives.push(segment.offset + directive);
            for (const range of parsed.uncertain) {
                result.uncertain.push({start: segment.offset + range.start, end: segment.offset + range.end});
            }
        }
        if (trackMacroStates && remainingMacroEntries > 0)
            result.macroStates = macroStates.sort((left, right) => left.start - right.start);
        stack.delete(file);
        return macros;
    }

    const source = await read(root);
    if (source === undefined || !pass.segments.length) return {sources, macroNames, rendererPragmas, complete: false};
    textCache.set(root, source);
    let macros: ReadonlyMap<string, string> = new Map([...initial, ...variantEnvironmentMacros(environment)]);
    for (const include of prelude) {
        if (cancelled()) break;
        const resolved = await resolve(root, include);
        const target = resolved && path.normalize(resolved);
        const text = target ? await read(target) : undefined;
        if (!target || text === undefined) {
            complete = false;
            continue;
        }
        textCache.set(target, text);
        macros = await visit(target, text, [{text, offset: 0}], macros, false);
    }
    await visit(root, source, pass.segments.map(segment => ({
        offset: segment.offset,
        text: source.slice(segment.offset, segment.offset + segment.text.length)
    })), macros, true);
    let halfType: HlslHalfType | undefined;
    const usesDxc = sources.some(source => source.segments.some(segment =>
        /^[ \t]*#[ \t]*pragma[ \t]+use_dxc\b/m.test(segment.text)));
    if (environment.shaderPrecisionModel && !usesDxc) {
        const cg = /^CGPROGRAM\b/.test(pass.segments[0]?.text ?? '');
        if (cg) {
            if (environment.shaderPrecisionModel === 'unified' ||
                environment.graphicsApi === 'metal' && environment.platformClass === 'mobile') halfType = 'min16float';
            else if (environment.graphicsApi === 'metal' && environment.platformClass === 'desktop') halfType = 'float';
        } else if (environment.graphicsApi === 'metal' && sources.length === 1 &&
            !sources[0].segments.some(segment => /^[ \t]*#[ \t]*include\b/m.test(segment.text))) {
            // Bare HLSL and Compute retain half as a distinct overload type.
            halfType = 'half';
        }
    }
    return {active, halfType, sources, macroNames, rendererPragmas, complete: complete && !cancelled()};
}

/** A physical expression may be included with different macro definitions. */
export function variantExpressionMacros(view: VariantSource, start: number, end: number) {
    const states = view.macroStates;
    if (!states?.length) return;
    let low = 0;
    let high = states.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (states[middle].start <= start) low = middle + 1;
        else high = middle;
    }
    if (!states[low] || end <= states[low].start) return states[low - 1]?.macros;
}
