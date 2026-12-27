import {hlslCallArityMatches, hlslExactCallTypes, scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslMethodAt, hlslStructs, HlslMemberAccess, HlslStruct} from './hlslMembers';
import {Segment} from './shader';
import {SourceSymbol, visibleSourceSymbols} from './sourceSymbols';
import {hlslNamespaceAt, hlslNamespaceScopes} from './hlslNamespaces';

interface Span { start: number; end: number }
const identifier = /^[A-Za-z_]\w*$/;
const numeric = /^(?:bool|(?:min10|min16)?float|half|fixed|double|(?:min12|min16)?int|(?:min16)?uint|dword)(?:[1-4](?:x[1-4])?)?$/;
const platformPrecision = /^(?:half|fixed|min(?:10|12|16)(?:float|int|uint))(?:[1-4](?:x[1-4])?)?$/;

export interface HlslMemberSource extends Segment {
    uri: string;
    uncertain?: readonly Span[];
    structs?: readonly HlslStruct[];
}

export interface HlslMemberType {
    type: string;
    declaration?: {uri: string; name: string; start: number};
}

export type HlslMemberTypeResolver = (source: HlslMemberSource, offset: number, type: string) => HlslMemberType | undefined;
export type HlslCallTypeResolver = (offset: number) => HlslMemberType | null | undefined;

const functionBindings = new WeakMap<HlslMemberSource, ReturnType<typeof scanHlslFunctionBindings>>();

function functionsIn(source: HlslMemberSource) {
    let bindings = functionBindings.get(source);
    if (!bindings) {
        bindings = scanHlslFunctionBindings(source);
        functionBindings.set(source, bindings);
    }
    return bindings;
}

// A conventional outer include guard does not make declarations optional at its
// first inclusion. Other static conditionals remain unresolved.
function staticConditionalRanges(segment: Segment): Span[] {
    const lines = [...segment.text.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)];
    const content = lines.filter(line => line[0].trim());
    const guard = /^\s*#\s*ifndef\s+([A-Za-z_]\w*)\s*$/.exec(content[0]?.[0] ?? '')?.[1];
    const second = /^\s*#\s*define\s+([A-Za-z_]\w*)\b/.exec(content[1]?.[0] ?? '')?.[1];
    const plainGuard = guard !== undefined && guard === second && /^\s*#\s*endif\s*$/.test(content.at(-1)?.[0] ?? '');
    const open: {line: number; branched: boolean}[] = [];
    const ranges: Span[] = [];
    for (const line of lines) {
        const directive = /^[ \t]*#[ \t]*(if|ifdef|ifndef|else|elif|endif)\b/.exec(line[0])?.[1];
        if (directive === 'if' || directive === 'ifdef' || directive === 'ifndef') {
            open.push({line: line.index, branched: false});
        } else if (directive === 'else' || directive === 'elif') {
            const enclosing = open.at(-1);
            if (enclosing) enclosing.branched = true;
        } else if (directive === 'endif') {
            const start = open.pop();
            if (!start || (plainGuard && !start.branched && start.line === content[0].index && line === content.at(-1))) continue;
            ranges.push({start: segment.offset + start.line, end: segment.offset + line.index + line[0].length});
        }
    }
    for (const start of open) ranges.push({start: segment.offset + start.line, end: segment.offset + segment.text.length});
    return ranges;
}

function fieldElementType(type: string, indices: number): string | undefined {
    const bracket = type.indexOf('[');
    if (bracket < 0) return indices === 0 ? type : undefined;
    const name = type.slice(0, bracket);
    let rank = 0;
    let depth = 0;
    for (let index = name.length; index < type.length; index++) {
        const character = type[index];
        if (character === '[') {
            if (depth === 0) rank++;
            depth++;
        } else if (character === ']') {
            if (depth === 0) return;
            depth--;
        } else if (depth === 0) return;
    }
    if (depth === 0 && rank === indices) return name;
}

function callReceiverType(active: HlslMemberSource, sources: readonly HlslMemberSource[], access: HlslMemberAccess,
    isUncertain: (source: HlslMemberSource, offset: number) => boolean,
    valueAt: (name: string, offset: number) => SourceSymbol | undefined, macros: ReadonlySet<string>,
    readType: (source: HlslMemberSource, offset: number, type: string) => HlslMemberType) {
    const name = access.receiver;
    const call = functionsIn(active).calls.find(item => item.start === access.receiverOffset && item.name === name);
    if (!call || call.qualified || isUncertain(active, call.start)) return;
    const types = call.arguments.map(argument => {
        const expression = active.text.slice(argument.start - active.offset, argument.end - active.offset);
        if (macros.has(/^[A-Za-z_]\w*/.exec(expression)?.[0] ?? '')) return;
        if (argument.type) {
            // Unity treats floating-point literals with precision suffixes as float.
            return /^(?:half|double)$/.test(argument.type) && /^[+\-.\d]/.test(expression) ? 'float' : argument.type;
        }
        if (!identifier.test(expression)) return;
        const symbol = valueAt(expression, argument.start);
        if (symbol?.value?.arrayRank === 0 && !macros.has(symbol.detail)) return symbol.detail;
    });
    const candidates = [];
    for (const source of sources) {
        if (!source.text.includes(name)) continue;
        const bindings = functionsIn(source);
        if (bindings.uncertainNames.includes(name)) return;
        for (const declaration of bindings.declarations) {
            if (declaration.name !== name || declaration.qualified ||
                (source === active && declaration.start >= call.start) ||
                !hlslCallArityMatches(declaration, types.length)) continue;
            if (isUncertain(source, declaration.start)) return;
            candidates.push({source, declaration});
        }
    }
    // Exact input matches take precedence. If ranking would require conversion
    // or l-value rules, every viable overload must agree on the return type.
    const uncertainRanking = candidates.some(({declaration}) => declaration.parameters.slice(0, types.length).some(parameter =>
        parameter.qualifier === 'out' || parameter.qualifier === 'inout' || platformPrecision.test(parameter.type))) ||
        types.some(type => type !== undefined && platformPrecision.test(type));
    const exact = uncertainRanking ? [] : candidates.filter(({declaration}) => hlslExactCallTypes(declaration, types));
    const possible = exact.length ? exact : candidates;
    const returns = possible.map(({source, declaration}) => declaration.returnType ?
        readType(source, declaration.returnTypeRange?.start ?? declaration.start, declaration.returnType) : undefined);
    if (returns[0] && returns.every(type => type?.type === returns[0]?.type)) return returns[0];
}

export function bindHlslMember(program: readonly Segment[], uri: string, sources: readonly HlslMemberSource[],
    access: HlslMemberAccess, macros: ReadonlySet<string>, includeNumericReceiver = false, resolveType?: HlslMemberTypeResolver,
    resolveCall?: HlslCallTypeResolver) {
    if (macros.has(access.receiver)) return;
    const ranges = new Map<HlslMemberSource, readonly Span[]>();
    const conditionalRanges = (source: HlslMemberSource) => {
        const intervals = ranges.get(source) ?? source.uncertain ?? staticConditionalRanges(source);
        ranges.set(source, intervals);
        return intervals;
    };
    const isUncertain = (source: HlslMemberSource, position: number) =>
        conditionalRanges(source).some(range => range.start <= position && position < range.end);
    const visible = (scope: readonly Segment[], name: string, offset: number) =>
        visibleSourceSymbols(scope, offset).find(symbol => symbol.name === name);
    const active = sources.find(source => source.uri === uri && source.offset === program[0]?.offset);
    const method = active && hlslMethodAt(active, access.receiverOffset, active.structs);
    if (active && method && (isUncertain(active, method.method.start) || isUncertain(active, access.receiverOffset))) return;
    const methodLocal = (name: string, offset: number) => method && visible([method.segment], name, offset);
    const readType = (source: HlslMemberSource, offset: number, type: string) => resolveType?.(source, offset, type) ?? {type};
    function declaredValue(symbol: SourceSymbol | undefined, source: HlslMemberSource | undefined) {
        if (!symbol?.value || symbol.value.ambiguous || !source || isUncertain(source, symbol.value.declarationStart)) return;
        return {symbol, source};
    }

    const includedValues = (name: string) => sources.filter(source => source.uri !== uri && source.text.includes(name))
        .map(source => ({source, symbol: visible([source], name, source.offset + source.text.length + 1)}))
        .filter(({symbol}) => symbol?.value);
    function valueAt(name: string, offset: number) {
        const scoped = methodLocal(name, offset);
        if (scoped?.value) return declaredValue(scoped, active);
        const local = visible(program, name, offset);
        if (local) return declaredValue(local,
            sources.find(source => source.uri === uri && source.offset === local.value?.segmentOffset));
        const matches = includedValues(name);
        if (matches.length !== 1) return;
        return declaredValue(matches[0].symbol, matches[0].source);
    }

    function fieldType(source: HlslMemberSource, field: HlslStruct['fields'][number], indices: number) {
        const resolved = readType(source, field.start, field.type);
        const type = fieldElementType(resolved.type, indices);
        return type ? {...resolved, type} : undefined;
    }

    let receiverType: HlslMemberType | undefined;
    const owner = method && !method.method.static && access.receiverOffset > method.method.body ? method.owner : undefined;
    if (access.receiverCall) {
        if (methodLocal(access.receiver, access.receiverOffset)?.value || visible(program, access.receiver, access.receiverOffset)?.value ||
            includedValues(access.receiver).length) return;
        const returned = resolveCall?.(access.receiverOffset);
        if (returned === null) return;
        if (active) receiverType = returned ?? callReceiverType(active, sources, access, isUncertain,
            (name, offset) => valueAt(name, offset)?.symbol, macros, readType);
    } else if (access.receiver === 'this') {
        if (active && owner && !access.receiverIndices) receiverType = readType(active, access.receiverOffset, owner.type);
    } else {
        const rank = access.receiverIndices ?? 0;
        const ownerFields = owner?.fields.filter(field => field.name === access.receiver) ?? [];
        if (ownerFields.length && !methodLocal(access.receiver, access.receiverOffset)?.value) {
            const [field] = ownerFields;
            if (active && ownerFields.length === 1 && !isUncertain(active, field.start)) receiverType = fieldType(active, field, rank);
        } else {
            const receiver = valueAt(access.receiver, access.receiverOffset);
            const value = receiver?.symbol.value;
            if (receiver && value && value.arrayRank >= 0 && value.arrayRank <= rank) {
                const resolved = readType(receiver.source, value.declarationStart, receiver.symbol.detail);
                const type = fieldElementType(resolved.type, rank - value.arrayRank);
                if (type) receiverType = {...resolved, type};
            }
        }
    }
    if (!receiverType) return;

    function membersOf({type, declaration: nominal}: HlslMemberType) {
        if (!nominal && (!identifier.test(type) || macros.has(type))) return;
        if (includeNumericReceiver && numeric.test(type) && /^[xyzwrgba]{0,4}$/.test(access.prefix))
            return {type, uri: '', fields: []};
        const matches = sources.flatMap(source => {
            if (!nominal) return (source.structs?.filter(struct => struct.type === type) ?? hlslStructs(source, type))
                .map(declaration => ({source, declaration}));
            if (source.uri !== nominal.uri || nominal.start < source.offset || nominal.start >= source.offset + source.text.length) return [];
            const scope = hlslNamespaceAt(hlslNamespaceScopes(source), nominal.start);
            return hlslStructs(scope.segment, nominal.name).filter(struct => struct.start <= nominal.start && nominal.start < struct.end)
                .map(declaration => ({source, declaration}));
        });
        if (matches.length !== 1) return;
        const {source, declaration} = matches[0];
        const counts = new Map<string, number>();
        for (const {name} of declaration.fields) counts.set(name, (counts.get(name) ?? 0) + 1);
        const fields = declaration.fields.filter(field => counts.get(field.name) === 1 &&
            !macros.has(field.name) && !isUncertain(source, field.start));
        const complete = Boolean(nominal && fields.length === declaration.fields.length &&
            !declaration.unparsedMembers && !declaration.hasMethods &&
            !conditionalRanges(source).some(range => range.start < declaration.end && declaration.start < range.end));
        return {type: declaration.type, uri: source.uri, fields, source, complete};
    }
    let binding = membersOf(receiverType);
    for (const component of access.parents ?? []) {
        const field = binding?.fields.find(candidate => candidate.name === component.name);
        const owner = binding && 'source' in binding ? binding.source : undefined;
        const type = owner && field && fieldType(owner, field, component.indices);
        if (!type) return;
        binding = membersOf(type);
    }
    if (binding && 'source' in binding) {
        const {type, uri, fields, complete} = binding;
        return {type, uri, fields, ...(complete ? {complete: true as const} : {})};
    }
    return binding;
}
