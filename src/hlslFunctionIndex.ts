import {ShaderPassContext, shaderPasses} from './passContexts';
import {cleanHlsl} from './hlslSignatures';
import {scanHlslFunctionBindings, HlslFunctionCall, HlslFunctionDeclaration, HlslEntryReference, HlslInclude} from './hlslFunctionBindings';
import {Segment} from './shader';
import {SourceSnapshot} from './shaderRefactorIndex';

type FunctionSyntax = {kind: 'declaration'; token: HlslFunctionDeclaration} |
    {kind: 'call'; token: HlslFunctionCall} | {kind: 'entry'; token: HlslEntryReference};

export type FunctionOccurrence = FunctionSyntax & {source: SourceSnapshot};

export interface HlslFunctionSelection {
    name: string;
    offset: number;
    occurrence: FunctionSyntax;
}

interface ParsedUnit {
    occurrences: FunctionSyntax[];
    includes: HlslInclude[];
    uncertain: boolean;
    conflict: boolean;
}

interface Resolution {
    occurrence: FunctionOccurrence;
    possible: Map<string, FunctionOccurrence>;
    definite: Set<string>;
    uncertain: boolean;
    conflict: boolean;
}

interface IndexInputs {
    programs: readonly ShaderPassContext[];
    read: (file: string) => Promise<SourceSnapshot | undefined>;
    resolve: (file: string, specifier: string) => Promise<string | undefined>;
    cancelled: () => boolean;
    editorIncludes: boolean;
}

const codeFile = /\.(?:compute|raytrace|hlsl|cginc|hlsli|hlslinc)$/i;

export function hlslPrograms(file: string, source: string): ShaderPassContext[] {
    if (/\.shader$/i.test(file)) return shaderPasses(file, source);
    return codeFile.test(file) ? [{id: file, file, label: file, offset: 0, segments: [{offset: 0, text: source}]}] : [];
}

function occurrences(parsed: ReturnType<typeof scanHlslFunctionBindings>): FunctionSyntax[] {
    return [
        ...parsed.declarations.map(token => ({kind: 'declaration' as const, token})),
        ...parsed.calls.map(token => ({kind: 'call' as const, token})),
        ...parsed.entries.map(token => ({kind: 'entry' as const, token}))
    ];
}

export function hlslFunctionSelection(segment: Segment, offset: number): HlslFunctionSelection | undefined {
    const scanned = occurrences(scanHlslFunctionBindings(segment));
    const occurrence = scanned.find(item => item.token.start <= offset && offset <= item.token.end);
    if (occurrence && !('qualified' in occurrence.token && occurrence.token.qualified))
        return {name: occurrence.token.name, offset: occurrence.token.start, occurrence};
}

function key(occurrence: FunctionOccurrence) {
    return occurrence.source.file + '\0' + occurrence.token.start;
}

type FunctionDeclaration = FunctionOccurrence & {kind: 'declaration'; token: HlslFunctionDeclaration};

function signature(declaration: HlslFunctionDeclaration) {
    return JSON.stringify(declaration.parameters.map(parameter => parameter.type));
}

function eligible(declaration: HlslFunctionDeclaration, call: HlslFunctionCall) {
    return declaration.parameters.length >= call.arguments.length &&
        declaration.parameters.slice(call.arguments.length).every(parameter => parameter.hasDefault);
}

function exact(declaration: HlslFunctionDeclaration, call: HlslFunctionCall) {
    return call.arguments.every((argument, index) => argument.type !== undefined &&
        argument.type === declaration.parameters[index].type &&
        !/^(?:out|inout)$/.test(declaration.parameters[index].qualifier ?? ''));
}

function candidates(item: FunctionOccurrence, declarations: FunctionDeclaration[], available: ReadonlyMap<string, boolean>) {
    if (item.kind === 'declaration') {
        const ownSignature = signature(item.token);
        return declarations.filter(declaration => signature(declaration.token) === ownSignature);
    }
    if (item.kind === 'entry') return declarations;
    const call = item.token;
    const visible = declarations.filter(declaration => available.has(signature(declaration.token)) && eligible(declaration.token, call));
    if (!call.arguments.every(argument => argument.type !== undefined)) return visible;
    const matches = visible.filter(declaration => exact(declaration.token, call));
    return matches.length ? matches : visible;
}

export async function indexHlslFunction(selection: HlslFunctionSelection, file: string, input: IndexInputs, newName?: string) {
    const parsedUnits = new Map<string, ParsedUnit>();
    const resolutions = new Map<string, Resolution>();
    const namePattern = new RegExp('\\b' + selection.name + '\\b');
    const replacement = newName && /^[A-Za-z_]\w*$/.test(newName) && newName !== selection.name
        ? new RegExp('\\b' + newName + '\\b') : undefined;

    function parse(source: SourceSnapshot, segment: Segment) {
        const id = source.file + '\0' + segment.offset;
        const saved = parsedUnits.get(id);
        if (saved) return saved;
        const parsed = scanHlslFunctionBindings(segment);
        const items = occurrences(parsed).filter(item => item.token.name === selection.name);
        const code = namePattern.test(segment.text) || replacement?.test(segment.text) ? cleanHlsl(segment.text) : '';
        const known = new Set(items.map(item => item.token.start - segment.offset));
        const names = new RegExp(namePattern.source, 'g');
        const unresolved = [...code.matchAll(names)].some(match => !known.has(match.index) &&
            !/(?:\.|->)\s*$/.test(code.slice(Math.max(0, match.index - 12), match.index)));
        const unresolvedNamespace = items.some(item => 'qualified' in item.token && item.token.qualified &&
            /::\s*$/.test(code.slice(Math.max(0, item.token.start - segment.offset - 12), item.token.start - segment.offset)));
        const unit = {
            occurrences: items.filter(item => !('qualified' in item.token && item.token.qualified)),
            includes: parsed.includes,
            uncertain: (items.length > 0 && !parsed.balanced) || unresolved || unresolvedNamespace ||
                parsed.macroNames.includes(selection.name) || parsed.uncertainNames.includes(selection.name),
            conflict: Boolean(replacement?.test(code) || newName && (parsed.macroNames.includes(newName) || parsed.uncertainNames.includes(newName)))
        };
        parsedUnits.set(id, unit);
        return unit;
    }

    for (const program of input.programs) {
        if (input.cancelled()) return;
        const root = await input.read(program.file);
        if (!root) continue;
        const seen = new Set<string>();
        const ordered: FunctionOccurrence[] = [];
        let uncertain = false;
        let conflict = false;
        async function include(source: SourceSnapshot, directive: HlslInclude, inheritedConditional: boolean) {
            const resolved = directive.specifier && await input.resolve(source.file, directive.specifier);
            if (!resolved) { uncertain = true; return; }
            if (seen.has(resolved)) return;
            if (seen.size >= 1024) { uncertain = true; return; }
            seen.add(resolved);
            const included = await input.read(resolved);
            if (!included) { uncertain = true; return; }
            await walk(included, {offset: 0, text: included.text}, inheritedConditional || directive.conditional, directive.pragmas);
        }
        async function walk(source: SourceSnapshot, segment: Segment, conditional: boolean, pragmas: boolean) {
            const parsed = parse(source, segment);
            uncertain ||= parsed.uncertain;
            conflict ||= parsed.conflict;
            const tokens = [...parsed.occurrences.map(value => ({start: value.token.start, value})),
                ...parsed.includes.map(directive => ({start: directive.start, directive}))]
                .sort((a, b) => a.start - b.start);
            for (const item of tokens) {
                if (input.cancelled()) return;
                if ('directive' in item) {
                    await include(source, item.directive, conditional);
                } else if (pragmas || item.value.kind !== 'entry') {
                    const value = item.value;
                    const token = conditional ? {...value.token, conditional: true} : value.token;
                    ordered.push({...value, token, source} as FunctionOccurrence);
                }
            }
        }
        const [active, ...shared] = program.segments;
        if (!active) continue;
        seen.add(root.file);
        if (/^CGPROGRAM\b/.test(active.text) && input.editorIncludes) {
            for (const specifier of ['HLSLSupport.cginc', 'UnityShaderVariables.cginc'])
                await include(root, {start: active.offset, conditional: false, specifier, pragmas: false}, false);
        }
        for (const segment of [...shared, active]) {
            const text = root.text.slice(segment.offset, segment.offset + segment.text.length);
            await walk(root, {...segment, text}, false, true);
        }
        const definitions = ordered.filter((item): item is FunctionDeclaration =>
            item.kind === 'declaration' && !item.token.prototype);
        const available = new Map<string, boolean>();
        for (const item of ordered) {
            if (item.kind === 'declaration') {
                const id = signature(item.token);
                available.set(id, available.get(id) === true || !item.token.conditional);
            }
            const possible = candidates(item, definitions, available);
            const unstable = uncertain || item.token.conditional || possible.some(candidate => candidate.token.conditional ||
                item.kind === 'call' && !available.get(signature(candidate.token)));
            const id = key(item);
            const result = resolutions.get(id) ?? {occurrence: item, possible: new Map(), definite: new Set(), uncertain: false, conflict: false};
            for (const candidate of possible) result.possible.set(key(candidate), candidate);
            if (possible.length === 1 && !unstable) result.definite.add(key(possible[0]));
            result.uncertain ||= unstable || possible.length !== 1;
            result.conflict ||= conflict;
            resolutions.set(id, result);
        }
    }
    if (input.cancelled()) return;
    const symbol = resolutions.get(file + '\0' + selection.offset);
    if (!symbol?.possible.size) return;
    if (symbol.possible.size !== 1) return {ambiguous: true as const};
    const [selected, definition] = [...symbol.possible][0];
    const related = [...resolutions.values()].filter(resolution => resolution.possible.has(selected));
    const proven = related.filter(resolution => resolution.definite.size === 1 && resolution.definite.has(selected) && !resolution.uncertain);
    return {
        ambiguous: false as const, definition,
        occurrences: proven.map(resolution => resolution.occurrence),
        safe: related.length === proven.length,
        conflict: related.some(resolution => resolution.conflict)
    };
}
