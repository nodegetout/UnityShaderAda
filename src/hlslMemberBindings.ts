import {hlslStructs, HlslMemberAccess, HlslStruct} from './hlslMembers';
import {Segment} from './shader';
import {SourceSymbol, visibleSourceSymbols} from './sourceSymbols';

interface Span { start: number; end: number }
const identifier = /^[A-Za-z_]\w*$/;
const numeric = /^(?:bool|(?:min10|min16)?float|half|fixed|double|(?:min12|min16)?int|(?:min16)?uint|dword)(?:[1-4](?:x[1-4])?)?$/;

export interface HlslMemberSource extends Segment {
    uri: string;
    uncertain?: readonly Span[];
    structs?: readonly HlslStruct[];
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
    const name = /^[A-Za-z_]\w*/.exec(type)?.[0];
    if (!name) return;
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

export function bindHlslMember(program: readonly Segment[], uri: string, sources: readonly HlslMemberSource[],
    access: HlslMemberAccess, macros: ReadonlySet<string>, includeNumericReceiver = false) {
    if (macros.has(access.receiver)) return;
    const ranges = new Map<HlslMemberSource, readonly Span[]>();
    const isUncertain = (source: HlslMemberSource, position: number) => {
        const intervals = ranges.get(source) ?? source.uncertain ?? staticConditionalRanges(source);
        ranges.set(source, intervals);
        return intervals.some(range => range.start <= position && position < range.end);
    };
    const visible = (scope: readonly Segment[], offset: number) =>
        visibleSourceSymbols(scope, offset).find(symbol => symbol.name === access.receiver);
    function declaredValue(symbol: SourceSymbol | undefined, source: HlslMemberSource | undefined) {
        if (!symbol?.value || symbol.value.ambiguous || !source || isUncertain(source, symbol.value.declarationStart)) return;
        return symbol;
    }

    const local = visible(program, access.receiverOffset);
    let receiver = local && declaredValue(local,
        sources.find(source => source.uri === uri && source.offset === local.value?.segmentOffset));
    if (!local) {
        const matches = sources.filter(source => source.uri !== uri)
            .map(source => ({source, symbol: visible([source], source.offset + source.text.length + 1)}))
            .filter(({symbol}) => symbol?.value);
        if (matches.length !== 1) return;
        receiver = declaredValue(matches[0].symbol, matches[0].source);
    }
    if (!receiver?.value || receiver.value.arrayRank !== (access.receiverIndices ?? 0)) return;

    const members = new Map<string, ReturnType<typeof membersOf>>();
    function membersOf(type: string) {
        if (!identifier.test(type) || macros.has(type)) return;
        if (includeNumericReceiver && numeric.test(type) && /^[xyzwrgba]{1,4}$/.test(access.prefix))
            return {type, uri: '', fields: []};
        const matches = sources.flatMap(source => (source.structs?.filter(struct => struct.type === type) ?? hlslStructs(source, type))
            .map(declaration => ({source, declaration})));
        if (matches.length !== 1) return;
        const {source, declaration} = matches[0];
        const counts = new Map<string, number>();
        for (const {name} of declaration.fields) counts.set(name, (counts.get(name) ?? 0) + 1);
        const fields = declaration.fields.filter(field => counts.get(field.name) === 1 &&
            !macros.has(field.name) && !isUncertain(source, field.start));
        return {type, uri: source.uri, fields};
    }
    function findMembers(type: string) {
        if (!members.has(type)) members.set(type, membersOf(type));
        return members.get(type);
    }
    let binding = findMembers(receiver.detail);
    for (const component of access.parents ?? []) {
        const field = binding?.fields.find(candidate => candidate.name === component.name);
        const type = field && fieldElementType(field.type, component.indices);
        if (!type) return;
        binding = findMembers(type);
    }
    return binding;
}
