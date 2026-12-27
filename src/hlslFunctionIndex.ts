import {ShaderPassContext, shaderPasses} from './passContexts';
import {activeHlslCallSite, cleanHlsl} from './hlslSignatures';
import {scanHlslDirectives, scanHlslFunctionBindings, hlslCallArityMatches, hlslExactCallTypes, HlslFunctionCall, HlslFunctionDeclaration,
    HlslEntryReference, HlslInclude} from './hlslFunctionBindings';
import {hlslPragmaMacroNames} from './hlslRefactorMacros';
import {hlslSignatureArguments, hlslStableSignatureType} from './hlslSignatureArgument';
import {hlslNamespaceAt, hlslNamespaceCompletion, hlslNamespacePaths, hlslNamespaceScopes, joinHlslNamespace} from './hlslNamespaces';
import {bestHlslOverloads, canHlslWriteBack} from './hlslOverloadResolution';
import {HlslTypeBindings, hlslStructIdentity} from './hlslTypeBindings';
import {hlslGlobalDeclarations} from './sourceSymbols';
import {Segment, withoutComments} from './shader';
import {SourceSnapshot} from './shaderRefactorIndex';
import type {VariantAnalysis, VariantSource} from './variantAnalysis';

type FunctionSyntax = {kind: 'declaration'; token: HlslFunctionDeclaration} |
    {kind: 'call'; token: HlslFunctionCall} | {kind: 'entry'; token: HlslEntryReference};

export type FunctionOccurrence = FunctionSyntax & {
    source: SourceSnapshot;
    segment?: Segment;
    macros?: ReadonlySet<string>;
    lineSensitive?: boolean;
    uncertainTypeRange?: (start: number, end: number) => boolean;
};

interface TypeEvent {
    name: string;
    start: number;
    end: number;
    namespace: string;
    nominal?: string;
    target?: string;
    conditional: boolean;
}

export interface HlslFunctionSelection {
    name: string;
    offset: number;
    occurrence: FunctionSyntax;
    prefix?: {segment: Segment; requestedParameters: number};
}

interface ParsedUnit {
    occurrences: FunctionSyntax[];
    includes: HlslInclude[];
    uncertain: boolean;
    conflict: boolean;
    macros: ReadonlySet<string>;
    lineSensitive: boolean;
    invocations: readonly {name: string; start: number; close: number}[];
    namespaces: ReturnType<typeof hlslNamespaceScopes>;
    types: TypeEvent[];
    conditionalRanges: readonly {start: number; end: number}[];
}

interface Resolution {
    occurrence: FunctionOccurrence;
    possible: Map<string, FunctionOccurrence>;
    definite: Set<string>;
    uncertain: boolean;
    conflict: boolean;
    macros: Set<string>;
    lineSensitive: boolean;
    visible: Map<string, FunctionDeclaration>;
}

export interface HlslFunctionIndexInputs {
    programs: readonly ShaderPassContext[];
    read: (file: string) => Promise<SourceSnapshot | undefined>;
    resolve: (file: string, specifier: string) => Promise<string | undefined>;
    cancelled: () => boolean;
    editorIncludes: boolean;
    signature?: boolean;
    rankOverloads?: boolean;
    includeCandidates?: boolean;
    projection?: VariantAnalysis;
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

function supported(item: FunctionSyntax) {
    return item.kind === 'entry' || !item.token.qualified || item.token.namespace !== undefined ||
        item.kind === 'call' && item.token.namespaceQualifier !== undefined;
}

export function hlslFunctionSelection(segment: Segment, offset: number): HlslFunctionSelection | undefined {
    const scanned = occurrences(scanHlslFunctionBindings(segment));
    const occurrence = scanned.find(item => item.token.start <= offset && offset <= item.token.end);
    if (occurrence && supported(occurrence))
        return {name: occurrence.token.name, offset: occurrence.token.start, occurrence};
}

export function partialHlslFunctionSelection(segment: Segment, offset: number): HlslFunctionSelection | undefined {
    const caret = offset - segment.offset;
    const call = activeHlslCallSite(segment.text, caret);
    if (!call) return;
    const complete = hlslFunctionSelection(segment, segment.offset + call.start);
    if (complete) return complete;
    const start = segment.offset + call.start;
    const namespace = hlslNamespaceAt(hlslNamespaceScopes(segment), start).path;
    const qualifier = call.qualified ? hlslNamespaceCompletion(segment.text, call.start + call.name.length,
        {offset: 0, text: segment.text})?.qualifier : undefined;
    if (call.qualified && qualifier === undefined) return;
    const typed = call.arguments.map(({start, end}) => ({start: segment.offset + start, end: segment.offset + end}));
    const pending = typed.length === call.argument;
    const text = segment.text.slice(0, caret) + (pending ? '0' : '') + call.closing;
    const token: HlslFunctionCall = {name: call.name, start, end: start + call.name.length, close: offset,
        qualified: call.qualified, conditional: scanHlslDirectives(segment).ranges.some(range => range.start <= start && start < range.end),
        ...(namespace ? {namespace} : {}), ...(qualifier === undefined ? {} : {namespaceQualifier: qualifier}),
        arguments: typed, list: {start: typed[0]?.start ?? offset, end: offset, slots: typed}};
    return {name: token.name, offset: start, occurrence: {kind: 'call', token},
        prefix: {segment: {...segment, text}, requestedParameters: typed.length ? Math.max(typed.length, call.argument + 1) : 0}};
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

function signature(declaration: FunctionDeclaration, types?: readonly (string | undefined)[]) {
    return JSON.stringify(declaration.token.parameters.map((parameter, index) =>
        types ? types[index] ?? ['unresolved', parameter.type] : parameter.type));
}

function overloadNamespace(item: FunctionSyntax) {
    return item.kind === 'entry' ? '' : item.token.namespace ?? '';
}

interface VisibleDeclaration {
    definite: boolean;
    defaults: Set<number>;
    definiteDefaults: Set<number>;
}

function candidates(item: FunctionOccurrence, declarations: FunctionDeclaration[], available: ReadonlyMap<string, VisibleDeclaration>,
    strict: boolean, exact?: readonly (string | undefined)[], ranked = false, requestedParameters?: number,
    writable?: readonly (string | undefined)[], canonical?: ReadonlyMap<FunctionDeclaration, readonly (string | undefined)[]>) {
    const id = (declaration: FunctionDeclaration) => signature(declaration, canonical?.get(declaration));
    if (item.kind === 'declaration') {
        const ownSignature = id(item);
        return declarations.filter(declaration => id(declaration) === ownSignature);
    }
    if (item.kind === 'entry') return declarations;
    const call = item.token;
    const types = exact ?? call.arguments.map(argument => argument.type);
    const visible = declarations.filter(declaration => {
        const {token} = declaration;
        const found = available.get(id(declaration));
        if (!found) return false;
        if (requestedParameters !== undefined) return token.parameters.length >= requestedParameters;
        if (!strict && !ranked) return hlslCallArityMatches(token, types.length);
        return token.parameters.length >= types.length &&
            token.parameters.slice(types.length).every((_, index) => found.defaults.has(types.length + index));
    });
    if (ranked) {
        const rankedCandidates = bestHlslOverloads(visible.map(declaration => {
            const declared = available.get(id(declaration))!;
            return {declaration, parameters: declaration.token.parameters.map((parameter, index) =>
                ({...parameter, type: canonical ? canonical.get(declaration)?.[index] ?? '\0unknown' : parameter.type,
                    hasDefault: declared.defaults.has(index)}))};
        }), types, requestedParameters !== undefined, writable).map(item => item.declaration);
        // Keep rejected output calls as potential references so an invalid call
        // cannot silently be left behind by an overload rename.
        return rankedCandidates.length ? rankedCandidates : visible.filter(declaration => declaration.token.parameters.some((parameter, index) =>
            (parameter.qualifier === 'out' || parameter.qualifier === 'inout') &&
            !canHlslWriteBack(writable?.[index], canonical ? canonical.get(declaration)?.[index] : parameter.type)));
    }
    if (!types.every(type => type !== undefined)) return visible;
    const matches = visible.filter(declaration => hlslExactCallTypes(declaration.token, types));
    return matches.length ? matches : visible;
}

export async function indexHlslFunction(selection: HlslFunctionSelection, file: string, input: HlslFunctionIndexInputs, newName?: string) {
    if (selection.prefix && !input.includeCandidates) return;
    const projection = input.projection;
    if (projection && (!projection.complete || !projection.active || newName !== undefined)) return;
    const resolveTypes = !input.signature && (input.rankOverloads || selection.occurrence.kind !== 'entry' &&
        (selection.occurrence.token.qualified || Boolean(selection.occurrence.token.namespace)));
    const parsedUnits = new Map<string, ParsedUnit>();
    const resolutions = new Map<string, Resolution>();
    const namePattern = new RegExp('\\b' + selection.name + '\\b');
    const replacement = newName && /^[A-Za-z_]\w*$/.test(newName) && newName !== selection.name
        ? new RegExp('\\b' + newName + '\\b') : undefined;

    const projectionIds = new Map(projection?.sources.map((view, index) => [view, index]));
    const projectionChildren = new Map<VariantSource, VariantSource[]>();
    for (const view of projection?.sources ?? []) {
        const parent = view.includedFrom?.source;
        if (!parent) continue;
        const children = projectionChildren.get(parent) ?? [];
        children.push(view);
        projectionChildren.set(parent, children);
    }

    function parse(source: SourceSnapshot, segment: Segment, view?: VariantSource, isPrefix = false) {
        const id = source.file + '\0' + segment.offset + '\0' + (view ? projectionIds.get(view) : 'source');
        const saved = parsedUnits.get(id);
        if (saved) return saved;
        const parsed = scanHlslFunctionBindings(segment);
        const items = occurrences(parsed).filter(item => item.token.name === selection.name);
        if (isPrefix) {
            const index = items.findIndex(item => item.token.start === selection.offset);
            if (index < 0) items.push(selection.occurrence);
            else items[index] = selection.occurrence;
        }
        const code = namePattern.test(segment.text) || replacement?.test(segment.text) ? cleanHlsl(segment.text) : '';
        const known = new Set(items.map(item => item.token.start - segment.offset));
        const names = new RegExp(namePattern.source, 'g');
        const unresolved = [...code.matchAll(names)].some(match => !known.has(match.index) &&
            !/(?:\.|->)\s*$/.test(code.slice(Math.max(0, match.index - 12), match.index)));
        const unresolvedNamespace = items.some(item => !supported(item) && 'qualified' in item.token && item.token.qualified &&
            /::\s*$/.test(code.slice(Math.max(0, item.token.start - segment.offset - 12), item.token.start - segment.offset)));
        const unresolvedScopedCall = input.signature && items.some(item => item.kind === 'call' && !supported(item) && item.token.qualified &&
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
        const namespaces = hlslNamespaceScopes(segment);
        const conditionalRanges = resolveTypes ? scanHlslDirectives(segment).ranges : [];
        const types = resolveTypes && /\b(?:struct|typedef)\b/.test(segment.text) ? namespaces.flatMap(scope =>
            hlslGlobalDeclarations(scope.segment).flatMap(({name, typeDeclaration}) => {
                if (!typeDeclaration || hlslNamespaceAt(namespaces, typeDeclaration.start) !== scope) return [];
                const {start, end, kind, target} = typeDeclaration;
                return [{name, start, end, namespace: scope.path, target, conditional: false,
                    nominal: kind === 'struct' ? hlslStructIdentity(source.file, scope.path, start) : undefined}];
            })) : [];
        const unit = {
            occurrences: items.filter(supported),
            includes: parsed.includes,
            uncertain: (items.length > 0 && !parsed.balanced) || unresolved || unresolvedNamespace ||
                Boolean(implicitEntry || unresolvedScopedCall) || splicedReference ||
                parsed.macroNames.includes(selection.name) || parsed.uncertainNames.includes(selection.name),
            conflict: Boolean(replacement?.test(code) || newName && (parsed.macroNames.includes(newName) || parsed.uncertainNames.includes(newName))),
            macros: new Set([...parsed.macroNames, ...(input.signature || input.rankOverloads ? hlslPragmaMacroNames(withoutComments(joined)) : [])]),
            lineSensitive: /\b__LINE__\b/.test(directives),
            invocations: [...parsed.calls, ...parsed.constructors], namespaces, types, conditionalRanges
        };
        parsedUnits.set(id, unit);
        return unit;
    }

    for (const program of projection ? [undefined] : input.programs) {
        if (input.cancelled()) return;
        const root = program && await input.read(program.file);
        if (program && !root) continue;
        const seen = new Set<string>();
        const stack = new Set<string>();
        const ordered: (FunctionOccurrence | {namespace: string} | {type: TypeEvent})[] = [];
        const macros = new Set(['__LINE__', '__FILE__', 'UNITY_VERSION', 'SHADER_TARGET']);
        for (const name of projection?.active?.cursorMacros?.keys() ?? []) macros.add(name);
        const invocations = new Map<string, ParsedUnit['invocations'][]>();
        let uncertain = false;
        let conflict = false;
        let lineSensitive = false;
        async function include(source: SourceSnapshot, directive: HlslInclude, inheritedConditional: boolean, namespace = '') {
            const resolved = directive.specifier && await input.resolve(source.file, directive.specifier);
            if (!resolved) { uncertain = true; return; }
            const key = resolved + '\0' + namespace;
            if (stack.has(resolved) || seen.has(key)) return;
            if (seen.size >= 1024) { uncertain = true; return; }
            seen.add(key);
            const included = await input.read(resolved);
            if (!included) { uncertain = true; return; }
            stack.add(resolved);
            await walk(included, {offset: 0, text: included.text}, inheritedConditional || directive.conditional, directive.pragmas, namespace);
            stack.delete(resolved);
        }
        async function walk(source: SourceSnapshot, segment: Segment, conditional: boolean, pragmas: boolean, inherited = '', view?: VariantSource) {
            const prefix = source.file === file && selection.prefix?.segment.offset === segment.offset ? selection.prefix : undefined;
            if (prefix) {
                const prefixLength = selection.occurrence.kind === 'call' ? selection.occurrence.token.close - segment.offset : 0;
                segment = view ? {...segment, text: segment.text.slice(0, prefixLength) + prefix.segment.text.slice(prefixLength)} : prefix.segment;
            }
            const parsed = parse(source, segment, view, prefix !== undefined);
            uncertain ||= parsed.uncertain;
            conflict ||= parsed.conflict;
            lineSensitive ||= parsed.lineSensitive;
            for (const name of parsed.macros) macros.add(name);
            if (!invocations.has(source.file)) invocations.set(source.file, []);
            invocations.get(source.file)!.push(parsed.invocations);
            const children = view ? (projectionChildren.get(view) ?? []).flatMap(child => {
                const start = child.includedFrom?.offset;
                return start !== undefined && segment.offset <= start && start < segment.offset + segment.text.length
                    ? [{start, child}] : [];
            }) : [];
            const tokens = [...parsed.occurrences.map(value => ({start: value.token.start, value})),
                ...(view ? children : parsed.includes.map(directive => ({start: directive.start, directive}))),
                ...parsed.types.map(type => ({start: type.end, type})),
                ...parsed.namespaces.slice(1).map(scope => ({start: scope.segment.offset, namespace: joinHlslNamespace(inherited, scope.path)}))]
                .sort((a, b) => a.start - b.start);
            const uncertainTypeRange = (start: number, end: number) => conditional ||
                (view?.uncertain ?? parsed.conditionalRanges).some(range => range.start < end && start < range.end);
            for (const item of tokens) {
                if (input.cancelled()) return;
                if ('namespace' in item) {
                    ordered.push({namespace: item.namespace});
                } else if ('type' in item) {
                    const type = item.type;
                    const namespace = joinHlslNamespace(inherited, type.namespace);
                    ordered.push({type: {...type, namespace, conditional: uncertainTypeRange(type.start, type.end),
                        nominal: type.nominal ? hlslStructIdentity(source.file, namespace, type.start) : undefined}});
                } else if ('child' in item) {
                    const namespace = hlslNamespaceAt(parsed.namespaces, item.start).path;
                    if (!await walkProjected(item.child, joinHlslNamespace(inherited, namespace))) uncertain = true;
                } else if ('directive' in item) {
                    const namespace = hlslNamespaceAt(parsed.namespaces, item.start).path;
                    await include(source, item.directive, conditional, joinHlslNamespace(inherited, namespace));
                } else if (pragmas || item.value.kind !== 'entry') {
                    const value = item.value;
                    const namespace = joinHlslNamespace(inherited, overloadNamespace(value));
                    const end = value.kind === 'entry' ? value.token.end : value.token.list.end + 1;
                    const uncertainSpan = view?.uncertain.some(range => range.start < end && value.token.start < range.end);
                    const token = {...value.token, ...(conditional || uncertainSpan ? {conditional: true} : {}), ...(namespace ? {namespace} : {})};
                    const lexical = hlslNamespaceAt(parsed.namespaces, item.start).segment;
                    ordered.push({...value, token, source, segment: lexical, uncertainTypeRange} as FunctionOccurrence);
                }
            }
        }
        async function walkProjected(view: VariantSource, namespace = '') {
            const source = await input.read(view.file);
            if (!source || source.text !== view.originalText || input.cancelled()) return false;
            const [active, ...shared] = view.segments;
            for (const segment of active ? [...shared, active] : []) await walk(source, segment, false, view.pragmas, namespace, view);
            return true;
        }
        if (projection) {
            for (const view of projection.sources) {
                if (!view.includedFrom && !await walkProjected(view)) return;
            }
        } else if (program && root) {
            const [active, ...shared] = program.segments;
            if (!active) continue;
            seen.add(root.file + '\0');
            stack.add(root.file);
            if (/^CGPROGRAM\b/.test(active.text) && input.editorIncludes) {
                for (const specifier of ['HLSLSupport.cginc', 'UnityShaderVariables.cginc'])
                    await include(root, {start: active.offset, conditional: false, specifier, pragmas: false}, false);
            }
            for (const segment of [...shared, active]) {
                const text = root.text.slice(segment.offset, segment.offset + segment.text.length);
                await walk(root, {...segment, text}, false, true);
            }
        }
        const macroNamespace = (name: string) => name.split('::').some(component => macros.has(component));
        // A textual qualifier that expands during compilation could refer to any of the families in this program.
        uncertain ||= ordered.some(item => 'kind' in item && (macroNamespace(overloadNamespace(item)) ||
            item.kind === 'call' && item.token.namespaceQualifier !== undefined && macroNamespace(item.token.namespaceQualifier)));
        const declarations = ordered.filter((item): item is FunctionDeclaration => 'kind' in item && item.kind === 'declaration');
        const definitions = declarations.filter(item => !item.token.prototype);
        const availableByNamespace = new Map<string, Map<string, VisibleDeclaration>>();
        const visibleDeclarations = new Map<string, FunctionDeclaration[]>();
        const namespaces = new Set<string>();
        const typeBindings = new HlslTypeBindings(macros);
        const canonical = resolveTypes ? new Map<FunctionDeclaration, (string | undefined)[]>() : undefined;
        const idOf = (declaration: FunctionDeclaration) => signature(declaration, canonical?.get(declaration));
        // The complete family is needed when checking earlier calls against definitions that follow a prototype.
        const typedCalls = new Map<FunctionOccurrence, {exact: (string | undefined)[]; writable?: (string | undefined)[]}>();
        const hasOutput = declarations.some(declaration => declaration.token.parameters.some(parameter =>
            parameter.qualifier === 'out' || parameter.qualifier === 'inout'));
        for (const item of ordered) {
            if ('type' in item) {
                typeBindings.declare(item.type);
            } else if (canonical && 'kind' in item) {
                const lexical = overloadNamespace(item);
                if (item.kind === 'declaration') {
                    canonical.set(item, item.token.parameters.map(parameter => typeBindings.resolve(lexical, parameter.type)));
                } else if (item.kind === 'call' && item.segment) {
                    const readArguments = hlslSignatureArguments(item.segment, macros, {file: item.source.file,
                        namespace: lexical, lookup: name => typeBindings.lookup(lexical, name),
                        uncertain: item.uncertainTypeRange ?? (() => false)});
                    const writable = hasOutput ? item.token.arguments.map(readArguments.writableType) : undefined;
                    const exact = item.token.arguments.map((argument, index) =>
                        readArguments.exact(argument) ?? writable?.[index] ?? readArguments.suggestedParameter(argument)?.type);
                    typedCalls.set(item, {exact, writable});
                }
            }
        }
        for (const item of ordered) {
            if (!('kind' in item)) {
                if ('namespace' in item) namespaces.add(item.namespace);
                continue;
            }
            const lexical = overloadNamespace(item);
            const qualifier = item.kind === 'call' ? item.token.namespaceQualifier : undefined;
            if (macroNamespace(lexical) || qualifier !== undefined && macroNamespace(qualifier)) continue;
            // Select the first namespace that declares the name, before testing its overloads.
            const scopes = item.kind === 'call' ? hlslNamespacePaths(lexical, qualifier)
                .filter(name => (!name || namespaces.has(name)) && availableByNamespace.has(name)) : [lexical];
            const [namespace, ...outerScopes] = scopes;
            if (namespace === undefined) continue;
            const ranked = !!(input.rankOverloads || namespace || qualifier !== undefined);
            const prefix = item.source.file === file && item.token.start === selection.offset ? selection.prefix : undefined;
            const available = availableByNamespace.get(namespace) ?? new Map<string, VisibleDeclaration>();
            const visible = visibleDeclarations.get(namespace) ?? [];
            const group = definitions.filter(candidate => overloadNamespace(candidate) === namespace);
            if (prefix) for (const prototype of visible) {
                if (!group.some(candidate => idOf(candidate) === idOf(prototype))) group.push(prototype);
            }
            const groupDeclarations = declarations.filter(candidate => overloadNamespace(candidate) === namespace);
            const overloads = new Set(group.map(idOf));
            const unstableSignature = (input.signature || ranked) && (macros.has(selection.name) ||
                groupDeclarations.some(candidate => !overloads.has(idOf(candidate))) ||
                group.length > 1 && groupDeclarations.some(candidate => canonical ?
                    canonical.get(candidate)?.some(parameter => parameter === undefined) :
                    candidate.token.parameters.some(parameter => !hlslStableSignatureType(parameter.type, macros))));
            if (item.kind === 'declaration') {
                const id = idOf(item);
                const seen = available.get(id) ?? {definite: false, defaults: new Set<number>(), definiteDefaults: new Set<number>()};
                seen.definite ||= !item.token.conditional;
                if (input.signature || ranked) item.token.parameters.forEach((parameter, index) => {
                    if (!parameter.hasDefault) return;
                    seen.defaults.add(index);
                    if (!item.token.conditional) seen.definiteDefaults.add(index);
                });
                available.set(id, seen);
                availableByNamespace.set(namespace, available);
                visible.push(item);
                visibleDeclarations.set(namespace, visible);
            }
            const typed = typedCalls.get(item);
            const argumentReader = !typed && (input.signature || ranked) && item.kind === 'call' && item.segment
                ? hlslSignatureArguments(item.segment, macros) : undefined;
            const writable = typed?.writable ?? (ranked && argumentReader && item.kind === 'call' &&
                group.some(candidate => candidate.token.parameters.some(parameter => parameter.qualifier === 'out' || parameter.qualifier === 'inout'))
                ? item.token.arguments.map(argumentReader.writableType) : undefined);
            const exact = typed?.exact ?? (argumentReader && item.kind === 'call' ? item.token.arguments.map((argument, index) =>
                argumentReader.exact(argument) ?? writable?.[index] ?? (ranked ? argumentReader.suggestedParameter(argument)?.type : undefined)) : undefined);
            const possible = candidates(item, group, available, Boolean(input.signature), exact, ranked, prefix?.requestedParameters, writable, canonical);
            const outerVisible: FunctionDeclaration[] = [];
            const conditionalScope = outerScopes.length > 0 && ![...available.values()].some(candidate => candidate.definite);
            if (conditionalScope) for (const outer of outerScopes) {
                const outerAvailable = availableByNamespace.get(outer)!;
                const outerGroup = definitions.filter(candidate => overloadNamespace(candidate) === outer);
                possible.push(...candidates(item, outerGroup, outerAvailable, Boolean(input.signature), exact, ranked,
                    prefix?.requestedParameters, writable, canonical));
                outerVisible.push(...(visibleDeclarations.get(outer) ?? []));
                if ([...outerAvailable.values()].some(candidate => candidate.definite)) break;
            }
            const macroCall = (input.signature || ranked) && invocations.get(item.source.file)?.some(group => group.some(invocation =>
                macros.has(invocation.name) && invocation.start <= item.token.start && item.token.end < invocation.close));
            const unstable = uncertain || conditionalScope || Boolean(unstableSignature || macroCall) || item.token.conditional || possible.some(candidate => {
                if (candidate.token.conditional) return true;
                if (item.kind !== 'call') return false;
                const visibility = available.get(idOf(candidate));
                return !visibility?.definite || Boolean(!prefix && (input.signature || ranked) && candidate.token.parameters.slice(item.token.arguments.length)
                    .some((_, index) => !visibility.definiteDefaults.has(item.token.arguments.length + index))) ||
                    ranked && candidate.token.parameters.some((parameter, index) =>
                        (parameter.qualifier === 'out' || parameter.qualifier === 'inout') &&
                        !(canonical ? canHlslWriteBack(writable?.[index], canonical.get(candidate)?.[index]) : writable?.[index] === parameter.type));
            });
            const id = key(item);
            const result = resolutions.get(id) ?? {occurrence: item, possible: new Map(), definite: new Set(), uncertain: false,
                conflict: false, macros: new Set<string>(), lineSensitive: false, visible: new Map<string, FunctionDeclaration>()};
            for (const candidate of possible) result.possible.set(key(candidate), candidate);
            if (input.includeCandidates) for (const candidate of [...visible, ...outerVisible]) result.visible.set(key(candidate), candidate);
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
    if (!symbol) return;
    const hints = input.includeCandidates ? {visible: [...symbol.visible.values()],
        active: !symbol.uncertain && symbol.possible.size === 1 ? [...symbol.possible.values()][0] : undefined} : {};
    if (symbol.possible.size !== 1) return symbol.possible.size || input.includeCandidates ? {ambiguous: true as const, ...hints} : undefined;
    const [selected, definition] = [...symbol.possible][0];
    const related = [...resolutions.values()].filter(resolution => resolution.possible.has(selected));
    const proven = related.filter(resolution => resolution.definite.size === 1 && resolution.definite.has(selected) && !resolution.uncertain);
    return {
        ambiguous: false as const, definition,
        occurrences: proven.map(resolution => input.signature ? {...resolution.occurrence, macros: resolution.macros,
            lineSensitive: resolution.lineSensitive} : resolution.occurrence),
        safe: related.length === proven.length,
        conflict: related.some(resolution => resolution.conflict), ...hints
    };
}
