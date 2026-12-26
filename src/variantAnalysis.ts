import * as path from 'node:path';
import { ShaderPassContext } from './passContexts';
import { analyzePreprocessor, unknownMacro } from './preprocessor';
import { Segment, withoutComments } from './shader';
import { resolvesVariantMacro, VariantEnvironment, variantEnvironmentMacros } from './variantEnvironment';

export interface VariantSource {
    file: string;
    originalText: string;
    segments: Segment[];
    inactive: {start: number; end: number}[];
    uncertain: {start: number; end: number}[];
    cursorMacros?: ReadonlyMap<string, string>;
}

export interface VariantAnalysis {
    active?: VariantSource;
    sources: VariantSource[];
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
): Promise<VariantAnalysis> {
    const sources: VariantSource[] = [];
    const root = path.normalize(pass.file);
    const query = path.normalize(queryFile);
    const stack = new Set<string>();
    const textCache = new Map<string, string>();
    let active: VariantSource | undefined;
    let remainingIncludes = 512;

    async function visit(file: string, originalText: string, segments: Segment[], initialMacros: ReadonlyMap<string, string>) {
        if (cancelled()) return initialMacros;
        stack.add(file);
        const result: VariantSource = {file, originalText, segments: [], inactive: [], uncertain: []};
        sources.push(result);
        if (file === query && !active) active = result;
        let macros = initialMacros;
        // The language services place the program first, but its inherited
        // shared blocks are compiled before the program.
        const [program, ...shared] = segments;
        for (const segment of [...shared, program]) {
            if (cancelled()) break;
            const capture = result === active && segment.offset <= offset && offset <= segment.offset + segment.text.length
                ? offset - segment.offset : undefined;
            const known = new Map(macros);
            // Leave compiler macros that are outside the selected context unknown.
            for (const symbol of segment.text.matchAll(/\b(?:SHADER_(?:API_\w+|STAGE_\w+|TARGET)|UNITY_(?:VERSION|EDITOR|REVERSED_Z|UV_STARTS_AT_TOP|NEAR_CLIP_VALUE))\b/g)) {
                const name = symbol[0];
                if (!known.has(name) && !resolvesVariantMacro(name, environment)) known.set(name, unknownMacro);
            }
            const parsed = await analyzePreprocessor(segment.text, known, async (specifier, _includeOffset, includeMacros) => {
                if (cancelled() || remainingIncludes <= 0 || stack.size >= 64) return;
                const resolved = await resolve(file, specifier);
                if (!resolved) return;
                const target = path.normalize(resolved);
                if (stack.has(target)) return;
                remainingIncludes--;
                const text = textCache.get(target) ?? await read(target);
                if (text === undefined) return;
                textCache.set(target, text);
                return visit(target, text, [{text, offset: 0}], includeMacros);
            }, capture);
            macros = parsed.macros;
            if (parsed.macrosAtOffset) result.cursorMacros = parsed.macrosAtOffset;
            const evaluated = {text: withoutComments(parsed.text), offset: segment.offset};
            if (segment === program) result.segments.unshift(evaluated);
            else result.segments.push(evaluated);
            for (const range of parsed.inactive) {
                result.inactive.push({start: segment.offset + range.start, end: segment.offset + range.end});
            }
            for (const range of parsed.uncertain) {
                result.uncertain.push({start: segment.offset + range.start, end: segment.offset + range.end});
            }
        }
        stack.delete(file);
        return macros;
    }

    const source = await read(root);
    if (source === undefined || !pass.segments.length) return {sources};
    textCache.set(root, source);
    await visit(root, source, pass.segments.map(segment => ({
        offset: segment.offset,
        text: source.slice(segment.offset, segment.offset + segment.text.length)
    })), new Map([...initial, ...variantEnvironmentMacros(environment)]));
    return {active, sources};
}
