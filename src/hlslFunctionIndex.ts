import {ShaderPassContext, shaderPasses} from './passContexts';
import {cleanHlsl} from './hlslSignatures';
import {scanHlslFunctionBindings, hlslCallArityMatches, hlslExactCallTypes, HlslFunctionCall, HlslFunctionDeclaration,
    HlslEntryReference, HlslInclude} from './hlslFunctionBindings';
import {hlslPragmaMacroNames} from './hlslRefactorMacros';
import {hlslSignatureArguments, hlslStableSignatureType} from './hlslSignatureArgument';
import {Segment, withoutComments} from './shader';
import {SourceSnapshot} from './shaderRefactorIndex';

type FunctionSyntax = {kind: 'declaration'; token: HlslFunctionDeclaration} |
    {kind: 'call'; token: HlslFunctionCall} | {kind: 'entry'; token: HlslEntryReference};

export type FunctionOccurrence = FunctionSyntax & {
    source: SourceSnapshot;
    segment?: Segment;
    macros?: ReadonlySet<string>;
    lineSensitive?: boolean;
};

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
    macros: ReadonlySet<string>;
    lineSensitive: boolean;
    invocations: readonly {name: string; start: number; close: number}[];
}

interface Resolution {
    occurrence: FunctionOccurrence;
    possible: Map<string, FunctionOccurrence>;
    definite: Set<string>;
    uncertain: boolean;
    conflict: boolean;
    macros: Set<string>;
    lineSensitive: boolean;
}

export interface HlslFunctionIndexInputs {
    programs: readonly ShaderPassContext[];
    read: (file: string) => Promise<SourceSnapshot | undefined>;
    resolve: (file: string, specifier: string) => Promise<string | undefined>;
    cancelled: () => boolean;
    editorIncludes: boolean;
    signature?: boolean;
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

export function hlslSignatureSelection(segment: Segment, offset: number) {
    const scanned = occurrences(scanHlslFunctionBindings(segment));
    const local = scanned.filter(item => item.kind !== 'entry' && !item.token.qualified && item.token.list.slots.length &&
        item.token.list.start <= offset && offset <= item.token.list.end)
        .sort((a, b) => b.token.start - a.token.start)[0];
    if (!local || local.kind === 'entry') return;
    const parameter = local.token.list.slots.findIndex(span => span.start <= offset && offset <= span.end);
    if (parameter < 0) return;
    return {selection: {name: local.token.name, offset: local.token.start, occurrence: local}, parameter};
}

export function hlslReturnTypeSelection(segment: Segment, offset: number) {
    const scanned = occurrences(scanHlslFunctionBindings(segment));
    for (const occurrence of scanned) {
        if (occurrence.kind === 'entry' || occurrence.token.qualified) continue;
        const ranges = occurrence.kind === 'declaration' && occurrence.token.returnTypeRange ?
            [occurrence.token.returnTypeRange, occurrence.token] : [occurrence.token];
        const range = ranges.find(item => item.start <= offset && offset <= item.end);
        if (range) return {selection: {name: occurrence.token.name, offset: occurrence.token.start, occurrence}, range};
    }
}

function key(occurrence: FunctionOccurrence) {
    return occurrence.source.file + '\0' + occurrence.token.start;
}

type FunctionDeclaration = FunctionOccurrence & {kind: 'declaration'; token: HlslFunctionDeclaration};

function signature(declaration: HlslFunctionDeclaration) {
    return JSON.stringify(declaration.parameters.map(parameter => parameter.type));
}

interface VisibleDeclaration {
    definite: boolean;
    defaults: Set<number>;
    definiteDefaults: Set<number>;
}

function candidates(item: FunctionOccurrence, declarations: FunctionDeclaration[], available: ReadonlyMap<string, VisibleDeclaration>,
    strict: boolean, exact?: readonly (string | undefined)[]) {
    if (item.kind === 'declaration') {
        const ownSignature = signature(item.token);
        return declarations.filter(declaration => signature(declaration.token) === ownSignature);
    }
    if (item.kind === 'entry') return declarations;
    const call = item.token;
    const types = exact ?? call.arguments.map(argument => argument.type);
    const visible = declarations.filter(({token}) => {
        const found = available.get(signature(token));
        if (!found) return false;
        if (!strict) return hlslCallArityMatches(token, types.length);
        return token.parameters.length >= types.length &&
            token.parameters.slice(types.length).every((_, index) => found.defaults.has(types.length + index));
    });
    if (!types.every(type => type !== undefined)) return visible;
    const matches = visible.filter(declaration => hlslExactCallTypes(declaration.token, types));
    return matches.length ? matches : visible;
}

export async function indexHlslFunction(selection: HlslFunctionSelection, file: string, input: HlslFunctionIndexInputs, newName?: string) {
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
        const unresolvedScopedCall = input.signature && items.some(item => item.kind === 'call' && item.token.qualified &&
            !/(?:\.|->)\s*$/.test(code.slice(Math.max(0, item.token.start - segment.offset - 12), item.token.start - segment.offset)));
        const joined = input.signature ? segment.text.replace(/\\(?:\r\n|\r|\n)/g, '') : segment.text;
        const splicedReference = joined !== segment.text &&
            [...cleanHlsl(joined).matchAll(names)].length > [...code.matchAll(names)].length;
        const directives = input.signature ? withoutComments(joined) : '';
        const implicitEntry = input.signature && (
            new RegExp('\\bpatchconstantfunc\\s*\\(\\s*"' + selection.name + '"').test(cleanHlsl(segment.text, true)) ||
            /^Lighting/.test(selection.name) && /^[ \t]*#[ \t]*pragma[ \t]+surface\b/m.test(directives) ||
            [...directives.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+surface\b[^\r\n]*/gm)].some(item => namePattern.test(item[0]) &&
                !parsed.entries.some(entry => entry.stage === 'surface' && entry.name === selection.name)));
        const unit = {
            occurrences: items.filter(item => !('qualified' in item.token && item.token.qualified)),
            includes: parsed.includes,
            uncertain: (items.length > 0 && !parsed.balanced) || unresolved || unresolvedNamespace ||
                Boolean(implicitEntry || unresolvedScopedCall) || splicedReference ||
                parsed.macroNames.includes(selection.name) || parsed.uncertainNames.includes(selection.name),
            conflict: Boolean(replacement?.test(code) || newName && (parsed.macroNames.includes(newName) || parsed.uncertainNames.includes(newName))),
            macros: input.signature ? new Set([...parsed.macroNames, ...hlslPragmaMacroNames(directives)]) : new Set<string>(),
            lineSensitive: /\b__LINE__\b/.test(directives),
            invocations: input.signature ? [...parsed.calls, ...parsed.constructors] : []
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
        const macros = new Set(['__LINE__', '__FILE__', 'UNITY_VERSION', 'SHADER_TARGET']);
        const invocations = new Map<string, ParsedUnit['invocations'][]>();
        let uncertain = false;
        let conflict = false;
        let lineSensitive = false;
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
            if (input.signature) {
                lineSensitive ||= parsed.lineSensitive;
                for (const name of parsed.macros) macros.add(name);
                if (!invocations.has(source.file)) invocations.set(source.file, []);
                invocations.get(source.file)!.push(parsed.invocations);
            }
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
                    ordered.push({...value, token, source, ...(input.signature ? {segment} : {})} as FunctionOccurrence);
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
        const declarations = ordered.filter((item): item is FunctionDeclaration => item.kind === 'declaration');
        const overloads = new Set(definitions.map(item => signature(item.token)));
        const unstableSignature = input.signature && (macros.has(selection.name) ||
            declarations.some(item => !overloads.has(signature(item.token))) ||
            overloads.size > 1 && declarations.some(item => item.token.parameters.some(parameter => !hlslStableSignatureType(parameter.type, macros))));
        const available = new Map<string, VisibleDeclaration>();
        for (const item of ordered) {
            if (item.kind === 'declaration') {
                const id = signature(item.token);
                const seen = available.get(id) ?? {definite: false, defaults: new Set<number>(), definiteDefaults: new Set<number>()};
                seen.definite ||= !item.token.conditional;
                if (input.signature) item.token.parameters.forEach((parameter, index) => {
                    if (!parameter.hasDefault) return;
                    seen.defaults.add(index);
                    if (!item.token.conditional) seen.definiteDefaults.add(index);
                });
                available.set(id, seen);
            }
            const exact = input.signature && item.kind === 'call' && item.segment && overloads.size > 1
                ? item.token.arguments.map(hlslSignatureArguments(item.segment, macros).exact) : undefined;
            const possible = candidates(item, definitions, available, Boolean(input.signature), exact);
            const macroCall = input.signature && invocations.get(item.source.file)?.some(group => group.some(invocation =>
                macros.has(invocation.name) && invocation.start <= item.token.start && item.token.end < invocation.close));
            const unstable = uncertain || Boolean(unstableSignature || macroCall) || item.token.conditional || possible.some(candidate => {
                if (candidate.token.conditional) return true;
                if (item.kind !== 'call') return false;
                const visibility = available.get(signature(candidate.token));
                return !visibility?.definite || Boolean(input.signature && candidate.token.parameters.slice(item.token.arguments.length)
                    .some((_, index) => !visibility.definiteDefaults.has(item.token.arguments.length + index)));
            });
            const id = key(item);
            const result = resolutions.get(id) ?? {occurrence: item, possible: new Map(), definite: new Set(), uncertain: false,
                conflict: false, macros: new Set<string>(), lineSensitive: false};
            for (const candidate of possible) result.possible.set(key(candidate), candidate);
            if (possible.length === 1 && !unstable) result.definite.add(key(possible[0]));
            result.uncertain ||= unstable || possible.length !== 1;
            result.conflict ||= conflict;
            if (input.signature) for (const name of macros) result.macros.add(name);
            result.lineSensitive ||= lineSensitive;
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
        occurrences: proven.map(resolution => input.signature ? {...resolution.occurrence, macros: resolution.macros,
            lineSensitive: resolution.lineSensitive} : resolution.occurrence),
        safe: related.length === proven.length,
        conflict: related.some(resolution => resolution.conflict)
    };
}
