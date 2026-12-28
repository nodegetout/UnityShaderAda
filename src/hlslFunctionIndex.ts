import {ShaderPassContext, shaderPasses} from './passContexts';
import {activeHlslCallSite, cleanHlsl} from './hlslSignatures';
import {scanHlslDirectives, scanHlslFunctionBindings, hlslCallArityMatches, hlslExactCallTypes, HlslFunctionCall, HlslFunctionDeclaration,
    HlslEntryReference, HlslInclude} from './hlslFunctionBindings';
import {hlslPragmaMacroNames} from './hlslRefactorMacros';
import {hlslSignatureArguments, hlslStableSignatureType} from './hlslSignatureArgument';
import {hlslStructs, type HlslStructField} from './hlslMembers';
import {hlslNamespaceAt, hlslNamespaceCompletion, hlslNamespacePaths, hlslNamespaceScopes, joinHlslNamespace} from './hlslNamespaces';
import {canHlslWriteBack, rankHlslOverloads} from './hlslOverloadResolution';
import {expandHlslType, hlslTypeUsesMacro, HlslTypeBindings, hlslStructIdentity} from './hlslTypeBindings';
import {hlslGlobalDeclarations} from './sourceSymbols';
import {Segment, withoutComments} from './shader';
import {SourceSnapshot} from './shaderRefactorIndex';
import {analyzeVariant, variantExpressionMacros, type VariantAnalysis, type VariantSource} from './variantAnalysis';
import {unknownMacro} from './preprocessor';
import type {HlslHalfType, ShaderPrecisionModel} from './variantEnvironment';

type FunctionSyntax = {kind: 'declaration'; token: HlslFunctionDeclaration} |
    {kind: 'call'; token: HlslFunctionCall} | {kind: 'entry'; token: HlslEntryReference};

export type FunctionOccurrence = FunctionSyntax & {
    source: SourceSnapshot;
    segment?: Segment;
    macros?: ReadonlySet<string>;
    lineSensitive?: boolean;
    variantSource?: VariantSource;
    uncertainTypeRange?: (start: number, end: number) => boolean;
};

interface TypeEvent {
    name: string;
    start: number;
    end: number;
    namespace: string;
    nominal?: string;
    fields?: readonly HlslStructField[];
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
    uncertainNames: ReadonlySet<string>;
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
    blockedByArgument: boolean;
    conflict: boolean;
    macros: Set<string>;
    lineSensitive: boolean;
    visible: Map<string, FunctionDeclaration>;
    processed: number;
}

interface HlslOverloadIssue {
    start: number;
    end: number;
    code: 'hlsl-no-matching-overload' | 'hlsl-ambiguous-overload';
    message: string;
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
    shaderPrecisionModel?: ShaderPrecisionModel;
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
    returnType?: string;
}

function candidates(item: FunctionOccurrence, declarations: FunctionDeclaration[], available: ReadonlyMap<string, VisibleDeclaration>,
    strict: boolean, exact?: readonly (string | undefined)[], ranked = false, requestedParameters?: number,
    writable?: readonly (string | undefined)[], canonical?: ReadonlyMap<FunctionDeclaration, readonly (string | undefined)[]>,
    temporary?: readonly boolean[]): {possible: FunctionDeclaration[]; issue?: HlslOverloadIssue} {
    const id = (declaration: FunctionDeclaration) => signature(declaration, canonical?.get(declaration));
    if (item.kind === 'declaration') {
        const ownSignature = id(item);
        return {possible: declarations.filter(declaration => id(declaration) === ownSignature)};
    }
    if (item.kind === 'entry') return {possible: declarations};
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
        const ranking = rankHlslOverloads(visible.map(declaration => {
            const declared = available.get(id(declaration))!;
            return {declaration, parameters: declaration.token.parameters.map((parameter, index) =>
                ({...parameter, type: canonical ? canonical.get(declaration)?.[index] ?? '\0unknown' : parameter.type,
                    hasDefault: declared.defaults.has(index)}))};
        }), types, requestedParameters !== undefined, writable, temporary);
        const rankedCandidates = ranking.matches.map(item => item.declaration);
        const {start, end} = ranking.badArgument === undefined ? {start: call.calleeStart ?? call.start, end: call.close}
            : call.arguments[ranking.badArgument];
        const issue = ranking.ambiguous ? {start: call.start, end: call.end, code: 'hlsl-ambiguous-overload' as const,
            message: `Call to '${call.name}' is ambiguous.`} :
            ranking.reason && available.size > 0 ? {start, end, code: 'hlsl-no-matching-overload' as const,
                message: ranking.reason === 'arity' ?
                    `No overload of '${call.name}' accepts ${types.length} ${types.length === 1 ? 'argument' : 'arguments'}.` :
                    `No overload of '${call.name}' accepts these argument types.`} : undefined;
        // Keep rejected output calls as potential references so an invalid call
        // cannot silently be left behind by an overload rename.
        const possible = rankedCandidates.length ? rankedCandidates : visible.filter(declaration => declaration.token.parameters.some((parameter, index) =>
            (parameter.qualifier === 'out' || parameter.qualifier === 'inout') &&
            !canHlslWriteBack(writable?.[index], canonical ? canonical.get(declaration)?.[index] : parameter.type)));
        return {possible, issue};
    }
    if (!types.every(type => type !== undefined)) return {possible: visible};
    const matches = visible.filter(declaration => hlslExactCallTypes(declaration.token, types));
    return {possible: matches.length ? matches : visible};
}

async function resolveHlslFunctions(file: string, input: HlslFunctionIndexInputs, names: ReadonlySet<string>,
    selection?: HlslFunctionSelection, newName?: string) {
    if (selection?.prefix && !input.includeCandidates) return;
    const projection = input.projection;
    if (projection && (!projection.complete || !projection.active || newName !== undefined)) return;
    const resolveTypes = !input.signature && (input.rankOverloads || selection && selection.occurrence.kind !== 'entry' &&
        (selection.occurrence.token.qualified || Boolean(selection.occurrence.token.namespace)));
    const parsedUnits = new Map<string, ParsedUnit>();
    const resolutions = new Map<string, Resolution>();
    const issues = new Map<string, (HlslOverloadIssue | undefined)[]>();
    const namePattern = selection && new RegExp('\\b' + selection.name + '\\b');
    const replacement = newName && /^[A-Za-z_]\w*$/.test(newName) && newName !== selection?.name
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
        const items = occurrences(parsed).filter(item => resolveTypes || names.has(item.token.name));
        if (isPrefix && selection) {
            const index = items.findIndex(item => item.token.start === selection.offset);
            if (index < 0) items.push(selection.occurrence);
            else items[index] = selection.occurrence;
            items.sort((left, right) => left.token.start - right.token.start);
        }
        const code = resolveTypes || !namePattern || namePattern.test(segment.text) || replacement?.test(segment.text) ?
            cleanHlsl(segment.text) : '';
        const known = new Set(items.map(item => item.token.start - segment.offset));
        const uncertainNames = new Set([...parsed.macroNames, ...parsed.uncertainNames].filter(name => resolveTypes || names.has(name)));
        for (const match of code.matchAll(/\b[A-Za-z_]\w*\b/g)) {
            if (names.has(match[0]) && !known.has(match.index) &&
                !/(?:\.|->)\s*$/.test(code.slice(Math.max(0, match.index - 12), match.index))) uncertainNames.add(match[0]);
        }
        for (const item of items) {
            const preceding = code.slice(Math.max(0, item.token.start - segment.offset - 12), item.token.start - segment.offset);
            if (!parsed.balanced || !supported(item) && (/::\s*$/.test(preceding) ||
                input.signature && item.kind === 'call' && item.token.qualified && !/(?:\.|->)\s*$/.test(preceding)))
                uncertainNames.add(item.token.name);
        }
        const joined = input.signature ? segment.text.replace(/\\(?:\r\n|\r|\n)/g, '') : segment.text;
        const directives = input.signature ? withoutComments(joined) : '';
        const implicitEntry = input.signature && selection && namePattern && (
            new RegExp('\\bpatchconstantfunc\\s*\\(\\s*"' + selection.name + '"').test(cleanHlsl(segment.text, true)) ||
            /^Lighting/.test(selection.name) && /^[ \t]*#[ \t]*pragma[ \t]+surface\b/m.test(directives) ||
            [...directives.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+surface\b[^\r\n]*/gm)].some(item => namePattern.test(item[0]) &&
                !parsed.entries.some(entry => entry.stage === 'surface' && entry.name === selection.name)));
        if (selection && namePattern) {
            const pattern = new RegExp(namePattern.source, 'g');
            if (implicitEntry || joined !== segment.text &&
                [...cleanHlsl(joined).matchAll(pattern)].length > [...code.matchAll(pattern)].length)
                uncertainNames.add(selection.name);
        }
        const namespaces = hlslNamespaceScopes(segment);
        const conditionalRanges = resolveTypes ? scanHlslDirectives(segment).ranges : [];
        const types = resolveTypes && /\b(?:struct|typedef)\b/.test(segment.text) ? namespaces.flatMap(scope => {
            const structs = hlslStructs(scope.segment);
            return hlslGlobalDeclarations(scope.segment).flatMap(({name, typeDeclaration}) => {
                if (!typeDeclaration || hlslNamespaceAt(namespaces, typeDeclaration.start) !== scope) return [];
                const {start, end, kind, target} = typeDeclaration;
                const structure = kind === 'struct' && structs.find(struct => struct.type === name &&
                    struct.start <= start && start < struct.end);
                return [{name, start, end, namespace: scope.path, target, conditional: false,
                    nominal: kind === 'struct' ? hlslStructIdentity(source.file, scope.path, start) : undefined,
                    fields: structure && !structure.unparsedMembers ? structure.fields : undefined}];
            });
        }) : [];
        const unit = {
            occurrences: items.filter(supported),
            includes: parsed.includes,
            uncertainNames,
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
        const ordered: (FunctionOccurrence | {namespace: string} |
            {type: TypeEvent; source: SourceSnapshot; variantSource?: VariantSource})[] = [];
        const uncertainNames = new Set<string>();
        const macros = new Set(['__LINE__', '__FILE__', 'UNITY_VERSION', 'SHADER_TARGET']);
        for (const name of projection?.active?.cursorMacros?.keys() ?? []) macros.add(name);
        const pragmaMacros = new Set<string>();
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
            const prefix = source.file === file && selection?.prefix?.segment.offset === segment.offset ? selection.prefix : undefined;
            if (prefix && selection) {
                const prefixLength = selection.occurrence.kind === 'call' ? selection.occurrence.token.close - segment.offset : 0;
                segment = view ? {...segment, text: segment.text.slice(0, prefixLength) + prefix.segment.text.slice(prefixLength)} : prefix.segment;
            }
            const parsed = parse(source, segment, view, prefix !== undefined);
            for (const name of parsed.uncertainNames) uncertainNames.add(name);
            conflict ||= parsed.conflict;
            lineSensitive ||= parsed.lineSensitive;
            for (const name of parsed.macros) macros.add(name);
            if (!projection && resolveTypes && pragmas && segment.text.includes('#pragma')) {
                for (const name of hlslPragmaMacroNames(withoutComments(segment.text))) pragmaMacros.add(name);
            }
            if (!invocations.has(source.file)) invocations.set(source.file, []);
            invocations.get(source.file)!.push(parsed.invocations);
            const children = view ? (projectionChildren.get(view) ?? []).flatMap(child => {
                const start = child.includedFrom?.offset;
                return start !== undefined && segment.offset <= start && start < segment.offset + segment.text.length
                    ? [{start, child}] : [];
            }) : [];
            let enclosingCallEnd = -1;
            const relevant = parsed.occurrences.filter(item => {
                if (!resolveTypes || item.kind === 'declaration') return true;
                if (item.kind === 'entry') return names.has(item.token.name);
                if (names.has(item.token.name) && (selection || source.file === file)) {
                    enclosingCallEnd = Math.max(enclosingCallEnd, item.token.close);
                    return true;
                }
                return item.token.start < enclosingCallEnd && item.token.close <= enclosingCallEnd;
            });
            const tokens = [...relevant.map(value => ({
                // Arguments bind before the call that consumes them. Declarations and includes keep their source order.
                start: resolveTypes && value.kind === 'call' ? value.token.close : value.token.start, value
            })),
                ...(view ? children : parsed.includes.map(directive => ({start: directive.start, directive}))),
                ...parsed.types.map(type => ({start: type.end, type})),
                ...parsed.namespaces.slice(1).map(scope => ({start: scope.segment.offset, namespace: joinHlslNamespace(inherited, scope.path)}))]
                .sort((a, b) => a.start - b.start || ('value' in a && 'value' in b && a.value.kind === 'call' && b.value.kind === 'call' ?
                    b.value.token.start - a.value.token.start : 0));
            const uncertainTypeRange = (start: number, end: number) => conditional ||
                (view?.uncertain ?? parsed.conditionalRanges).some(range => range.start < end && start < range.end);
            const lexicalSegments = new Map<Segment, Segment>();
            for (const item of tokens) {
                if (input.cancelled()) return;
                if ('namespace' in item) {
                    ordered.push({namespace: item.namespace});
                } else if ('type' in item) {
                    const type = item.type;
                    const namespace = joinHlslNamespace(inherited, type.namespace);
                    ordered.push({source, variantSource: view, type: {...type, namespace,
                        conditional: uncertainTypeRange(type.start, type.end),
                        fields: type.fields?.filter(field => !uncertainTypeRange(field.start, field.end)),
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
                    const lexical = hlslNamespaceAt(parsed.namespaces, value.token.start).segment;
                    // Each inclusion owns its call results, even when the parsed text is cached or included under another namespace.
                    const instance = lexicalSegments.get(lexical) ?? {...lexical};
                    lexicalSegments.set(lexical, instance);
                    ordered.push({...value, token, source, segment: instance, variantSource: view, uncertainTypeRange} as FunctionOccurrence);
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
        // For project-wide references and rename, use the macros that are
        // provable without a selected keyword or platform. Keep the raw
        // occurrence graph so other variants still participate in safety checks.
        let macroViews: Map<string, VariantSource[]> | undefined;
        async function collectMacroViews() {
            if (!program || !root || macroViews) return;
            macroViews = new Map();
            if (uncertain) return;
            const prelude = input.editorIncludes && /^CGPROGRAM\b/.test(program.segments[0]?.text ?? '')
                ? ['HLSLSupport.cginc', 'UnityShaderVariables.cginc'] : [];
            const initial = new Map([...pragmaMacros, '__LINE__', '__FILE__'].map(name => [name, unknownMacro]));
            const parsed = await analyzeVariant(program, program.file, program.offset, initial,
                async file => (await input.read(file))?.text, input.resolve, input.cancelled, {shaderPrecisionModel: input.shaderPrecisionModel}, prelude,
                undefined, undefined, true);
            if (!parsed.complete) return;
            for (const view of parsed.sources) {
                const views = macroViews.get(view.file) ?? [];
                views.push(view);
                macroViews.set(view.file, views);
            }
            for (const name of parsed.macroNames) macros.add(name);
        }
        function macroValues(source: SourceSnapshot, start: number, end: number, projected?: VariantSource) {
            if (projected) return variantExpressionMacros(projected, start, end);
            const views = macroViews?.get(source.file);
            const view = views?.length === 1 && views[0];
            if (view && !view.uncertain.some(range => range.start < end && start < range.end) &&
                !view.inactive.some(range => range.start < end && start < range.end))
                return variantExpressionMacros(view, start, end);
        }
        const macroNamespace = (name: string) => name.split('::').some(component => macros.has(component));
        // A textual qualifier that expands during compilation could refer to any of the families in this program.
        for (const item of ordered) if ('kind' in item && (macroNamespace(overloadNamespace(item)) ||
            item.kind === 'call' && item.token.namespaceQualifier !== undefined && macroNamespace(item.token.namespaceQualifier)))
            uncertainNames.add(item.token.name);
        const relevantNames = new Set(names);
        for (const item of ordered) if ('kind' in item && item.kind === 'call') relevantNames.add(item.token.name);
        const declarations = ordered.filter((item): item is FunctionDeclaration => 'kind' in item && item.kind === 'declaration' &&
            relevantNames.has(item.token.name));
        interface Family {
            declarations: FunctionDeclaration[];
            definitions: FunctionDeclaration[];
            visible: FunctionDeclaration[];
            available: Map<string, VisibleDeclaration>;
        }
        const families = new Map<string, Family>();
        const familyKey = (name: string, namespace: string) => name + '\0' + namespace;
        for (const declaration of declarations) {
            const key = familyKey(declaration.token.name, overloadNamespace(declaration));
            const family: Family = families.get(key) ?? {declarations: [], definitions: [], visible: [], available: new Map()};
            family.declarations.push(declaration);
            if (!declaration.token.prototype) family.definitions.push(declaration);
            families.set(key, family);
        }
        const namespaces = new Set<string>();
        const usesTypeMacro = (type: string | undefined) => type !== undefined && hlslTypeUsesMacro(type, macros);
        if (!projection && resolveTypes && (
            declarations.some(item => item.token.parameters.some(parameter => usesTypeMacro(parameter.type)) ||
                usesTypeMacro(item.token.returnType)) ||
            ordered.some(item => 'type' in item && (usesTypeMacro(item.type.target) ||
                item.type.fields?.some(field => usesTypeMacro(field.type))))))
            await collectMacroViews();
        function expandedType(item: {source: SourceSnapshot; variantSource?: VariantSource}, spelling: string | undefined,
            position: number) {
            if (spelling) return expandHlslType(spelling, macros, macroValues(item.source, position, position + 1, item.variantSource));
        }
        const halfType: HlslHalfType | undefined = projection ? projection.halfType
            : input.shaderPrecisionModel === 'unified' && /^CGPROGRAM\b/.test(program?.segments[0]?.text ?? '') ? 'min16float' : undefined;
        const typeBindings = new HlslTypeBindings(macros, halfType);
        const members = new Map<string, Map<string, string | undefined>>();
        const canonical = resolveTypes ? new Map<FunctionDeclaration, (string | undefined)[]>() : undefined;
        const returnTypes = new Map<FunctionDeclaration, string | undefined>();
        const idOf = (declaration: FunctionDeclaration) => signature(declaration, canonical?.get(declaration));
        // Read definition types even when a call can only see an earlier prototype.
        for (const item of ordered) {
            if ('type' in item) {
                const {nominal, fields, namespace, conditional} = item.type;
                const type = item.type;
                typeBindings.declare({...type, target: expandedType(item, type.target, type.start)});
                if (nominal && fields && !conditional) {
                    const types = new Map<string, string | undefined>();
                    for (const field of fields) {
                        types.set(field.name, !types.has(field.name) && !macros.has(field.name) ?
                            typeBindings.resolve(namespace, expandedType(item, field.type, field.start) ?? field.type) : undefined);
                    }
                    members.set(nominal, types);
                }
            } else if (canonical && 'kind' in item && item.kind === 'declaration' && relevantNames.has(item.token.name)) {
                const lexical = overloadNamespace(item);
                const resolve = (type: string, position: number) => {
                    const spelling = expandedType(item, type, position);
                    if (spelling) return typeBindings.resolve(lexical, spelling);
                };
                canonical.set(item, item.token.parameters.map((parameter, index) =>
                    resolve(parameter.type, item.token.list.slots[index]?.start ?? parameter.nameRange.start)));
                if (item.token.returnType) returnTypes.set(item,
                    resolve(item.token.returnType, item.token.returnTypeRange?.start ?? item.token.start));
            }
        }
        const argumentTypes = new HlslTypeBindings(macros, halfType);
        const callContexts = new Map<Segment, {returns: Map<number, string>; blockedEnd: number;
            reader: ReturnType<typeof hlslSignatureArguments>}>();
        for (const item of ordered) {
            if (input.cancelled()) return;
            if (!('kind' in item)) {
                if ('namespace' in item) namespaces.add(item.namespace);
                else argumentTypes.declare({...item.type, target: expandedType(item, item.type.target, item.type.start)});
                continue;
            }
            if (!selection && item.kind === 'entry') continue;
            const name = item.token.name;
            const track = names.has(name) && (selection || item.source.file === file);
            const call = item.kind === 'call' ? item.token : undefined;
            const issueSites = track && call && item.source.file === file ? issues.get(key(item)) ?? [] : undefined;
            if (issueSites) {
                issueSites.push(undefined);
                issues.set(key(item), issueSites);
            }
            const lexical = overloadNamespace(item);
            const qualifier = call?.namespaceQualifier;
            const segment = item.segment;
            let context = call && canonical && segment ? callContexts.get(segment) : undefined;
            if (call && canonical && segment && !context) {
                context = {returns: new Map(), blockedEnd: -1,
                    reader: hlslSignatureArguments(segment, macros, {file: item.source.file, namespace: lexical, halfType,
                        lookup: name => argumentTypes.lookup(lexical, name), member: (type, name) => members.get(type)?.get(name),
                        uncertain: item.uncertainTypeRange ?? (() => false),
                        macroValues: (start, end) => macroValues(item.source, start, end, item.variantSource)})};
                callContexts.set(segment, context);
            }
            // Calls close in order within the segment. A failed call closed after this argument list opened is inside it.
            const blockedByArgument = Boolean(call && context && context.blockedEnd > call.list.start);
            // Select the first namespace that declares the name, before testing its overloads.
            const paths = call ? hlslNamespacePaths(lexical, qualifier) : [lexical];
            const scopes = call ? paths.filter(scope => (!scope || namespaces.has(scope)) &&
                Boolean(families.get(familyKey(name, scope))?.available.size)) : paths;
            const [namespace, ...outerScopes] = scopes;
            if (namespace === undefined || macroNamespace(lexical) || qualifier !== undefined && macroNamespace(qualifier)) {
                if (call && context && paths.some(scope => families.has(familyKey(name, scope))))
                    context.blockedEnd = call.close;
                continue;
            }
            const ranked = !!(input.rankOverloads || namespace || qualifier !== undefined);
            const prefix = item.source.file === file && item.token.start === selection?.offset ? selection.prefix : undefined;
            const family = families.get(familyKey(name, namespace));
            if (!family) continue;
            const {available, visible, declarations: groupDeclarations} = family;
            const group = prefix ? [...family.definitions] : family.definitions;
            if (prefix) for (const prototype of visible) {
                if (!group.some(candidate => idOf(candidate) === idOf(prototype))) group.push(prototype);
            }
            const overloads = new Set(group.map(idOf));
            const unstableSignature = (input.signature || ranked) && (macros.has(name) ||
                groupDeclarations.some(candidate => !overloads.has(idOf(candidate))) ||
                group.length > 1 && groupDeclarations.some(candidate => canonical ?
                    canonical.get(candidate)?.some(parameter => parameter === undefined) :
                    candidate.token.parameters.some(parameter => !hlslStableSignatureType(parameter.type, macros))));
            if (item.kind === 'declaration') {
                const id = idOf(item);
                const returnType = returnTypes.get(item);
                const seen = available.get(id) ?? {definite: false, defaults: new Set<number>(), definiteDefaults: new Set<number>(), returnType};
                if (seen.returnType !== returnType) seen.returnType = undefined;
                seen.definite ||= !item.token.conditional;
                if (input.signature || ranked) item.token.parameters.forEach((parameter, index) => {
                    if (!parameter.hasDefault) return;
                    seen.defaults.add(index);
                    if (!item.token.conditional) seen.definiteDefaults.add(index);
                });
                available.set(id, seen);
                visible.push(item);
            }
            const reader = context?.reader ?? ((input.signature || ranked) && call && segment ? hlslSignatureArguments(segment, macros) : undefined);
            const macroArguments = call && context && call.arguments.map(context.reader.macroArgument);
            if (macroArguments?.some(Boolean) && !projection && !macroViews) await collectMacroViews();
            const hasOutput = ranked && group.some(candidate => candidate.token.parameters.some(parameter =>
                parameter.qualifier === 'out' || parameter.qualifier === 'inout'));
            const writable = !blockedByArgument && call && reader && hasOutput ? call.arguments.map(reader.writableType) : undefined;
            const temporary = context && !blockedByArgument && call && hasOutput ? call.arguments.map(context.reader.vectorTemporary) : undefined;
            const exact = call && reader ? call.arguments.map((argument, index) => {
                if (blockedByArgument) return;
                if (context) return reader.overloadType(argument, writable?.[index], position => context.returns.get(position));
                return reader.exact(argument) ?? writable?.[index] ?? (ranked ? reader.suggestedParameter(argument)?.type : undefined);
            }) : undefined;
            const {possible, issue} = candidates(item, group, available, Boolean(input.signature), exact, ranked,
                prefix?.requestedParameters, writable, canonical, temporary);
            const outerVisible: FunctionDeclaration[] = [];
            const conditionalScope = outerScopes.length > 0 && ![...available.values()].some(candidate => candidate.definite);
            if (conditionalScope) for (const outer of outerScopes) {
                const outerFamily = families.get(familyKey(name, outer))!;
                possible.push(...candidates(item, outerFamily.definitions, outerFamily.available, Boolean(input.signature), exact, ranked,
                    prefix?.requestedParameters, writable, canonical, temporary).possible);
                outerVisible.push(...outerFamily.visible);
                if ([...outerFamily.available.values()].some(candidate => candidate.definite)) break;
            }
            const macroCall = (input.signature || ranked) && invocations.get(item.source.file)?.some(group => group.some(invocation =>
                macros.has(invocation.name) && invocation.start <= item.token.start && item.token.end < invocation.close));
            const unresolvedMacroArgument = macroArguments?.some((usesMacro, index) => usesMacro && exact?.[index] === undefined);
            const uncertainCall = unresolvedMacroArgument || blockedByArgument || uncertain || uncertainNames.has(name) || conditionalScope ||
                Boolean(unstableSignature || macroCall) || item.token.conditional;
            const unstable = uncertainCall || possible.some(candidate => {
                if (candidate.token.conditional) return true;
                if (item.kind !== 'call') return false;
                const visibility = available.get(idOf(candidate));
                return !visibility?.definite || Boolean(!prefix && (input.signature || ranked) && candidate.token.parameters.slice(item.token.arguments.length)
                    .some((_, index) => !visibility.definiteDefaults.has(item.token.arguments.length + index))) ||
                    ranked && candidate.token.parameters.some((parameter, index) =>
                        (parameter.qualifier === 'out' || parameter.qualifier === 'inout') &&
                        !(canonical ? canHlslWriteBack(writable?.[index], canonical.get(candidate)?.[index]) : writable?.[index] === parameter.type));
            });
            if (issueSites && issue && !prefix && !uncertainCall &&
                visible.every(candidate => !candidate.token.conditional) &&
                (issue.code === 'hlsl-no-matching-overload' || !unstable))
                issueSites[issueSites.length - 1] = issue;
            if (context && call && !prefix) {
                const winner = possible.length === 1 && !unstable && !issue ? possible[0] : undefined;
                const type = winner && returnTypes.get(winner);
                if (winner && type && available.get(idOf(winner))?.returnType === type) context.returns.set(call.start, type);
                else if (!winner || type || winner.token.returnType === 'void') context.blockedEnd = call.close;
            }
            if (!track) continue;
            const id = key(item);
            const result = resolutions.get(id) ?? {occurrence: item, possible: new Map(), definite: new Set(), uncertain: false,
                blockedByArgument: false, conflict: false, macros: new Set<string>(), lineSensitive: false,
                visible: new Map<string, FunctionDeclaration>(), processed: 0};
            result.processed++;
            for (const candidate of possible) result.possible.set(key(candidate), candidate);
            if (input.includeCandidates) for (const candidate of [...visible, ...outerVisible]) result.visible.set(key(candidate), candidate);
            if (possible.length === 1 && !unstable) result.definite.add(key(possible[0]));
            result.uncertain ||= unstable || possible.length !== 1;
            result.blockedByArgument ||= blockedByArgument;
            result.conflict ||= conflict;
            if (input.signature) for (const name of macros) result.macros.add(name);
            result.lineSensitive ||= lineSensitive;
            resolutions.set(id, result);
        }
    }
    if (input.cancelled()) return;
    return {resolutions, issues};
}

function agreedOverloadIssue(sites: readonly (HlslOverloadIssue | undefined)[] | undefined) {
    const first = sites?.[0];
    if (first && sites?.every(issue => issue?.code === first.code && issue.start === first.start && issue.end === first.end)) return first;
}

export async function hlslProgramCalls(file: string, segment: Segment, input: HlslFunctionIndexInputs) {
    const names = new Set(scanHlslFunctionBindings(segment).calls.filter(call => !call.qualified || call.namespaceQualifier !== undefined)
        .map(call => call.name));
    if (!names.size) return;
    const result = await resolveHlslFunctions(file, {...input, rankOverloads: true}, names);
    if (!result) return;
    const end = segment.offset + segment.text.length;
    const inScope = ({source, token}: FunctionOccurrence) => source.file === file && segment.offset <= token.start && token.start < end;
    const issues = [...result.resolutions.entries()].flatMap(([key, site]) => {
        const issue = inScope(site.occurrence) && agreedOverloadIssue(result.issues.get(key));
        return issue ? [issue] : [];
    });
    const returns = new Map<number, FunctionDeclaration>();
    const invalid = new Set<number>();
    for (const [id, site] of result.resolutions) {
        if (site.occurrence.kind !== 'call' || !inScope(site.occurrence)) continue;
        if (site.blockedByArgument || agreedOverloadIssue(result.issues.get(id))) invalid.add(site.occurrence.token.start);
        if (site.uncertain || site.possible.size !== 1 || site.processed !== result.issues.get(id)?.length) continue;
        const winner = site.possible.values().next().value;
        if (winner?.kind === 'declaration') returns.set(site.occurrence.token.start, winner);
    }
    return {issues, returns, invalid};
}

export async function indexHlslFunction(selection: HlslFunctionSelection, file: string, input: HlslFunctionIndexInputs, newName?: string) {
    const result = await resolveHlslFunctions(file, input, new Set([selection.name]), selection, newName);
    if (!result) return;
    const {resolutions, issues} = result;
    const selectedKey = file + '\0' + selection.offset;
    const symbol = resolutions.get(selectedKey);
    if (!symbol) return;
    const issue = agreedOverloadIssue(issues.get(selectedKey));
    const hints = {blockedByArgument: symbol.blockedByArgument, ...(input.includeCandidates ? {visible: [...symbol.visible.values()],
        active: !symbol.uncertain && symbol.possible.size === 1 ? [...symbol.possible.values()][0] : undefined} : {})};
    if (symbol.blockedByArgument || symbol.possible.size !== 1)
        return symbol.blockedByArgument || symbol.possible.size || input.includeCandidates || issue ?
            {ambiguous: true as const, ...hints, issue} : undefined;
    const [selected, definition] = [...symbol.possible][0];
    const related = [...resolutions.values()].filter(resolution => resolution.possible.has(selected));
    const proven = related.filter(resolution => resolution.definite.size === 1 && resolution.definite.has(selected) && !resolution.uncertain);
    return {
        ambiguous: false as const, definition,
        occurrences: proven.map(resolution => input.signature ? {...resolution.occurrence, macros: resolution.macros,
            lineSensitive: resolution.lineSensitive} : resolution.occurrence),
        safe: related.length === proven.length,
        conflict: related.some(resolution => resolution.conflict), ...hints, issue
    };
}
