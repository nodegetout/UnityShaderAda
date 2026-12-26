import {hlslMethodAt, type HlslStruct, type HlslStructMethod} from './hlslMembers';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments, type Segment} from './shader';
import {hlslLocalProbe} from './sourceSymbols';

type MethodContext = NonNullable<ReturnType<typeof hlslMethodAt>>;
type Tokens = ReturnType<typeof hlslTokens>;

function methodSource(source: Segment, method: HlslStructMethod): Segment {
    return {offset: method.start, text: source.text.slice(method.start - source.offset, method.end - source.offset)};
}

function unqualified(tokens: Tokens, index: number) {
    return !['.', '->', '::'].includes(tokens[index - 1]?.[0]) && tokens[index + 1]?.[0] !== '::';
}

function declarationLike(tokens: Tokens, index: number) {
    const previous = tokens[index - 1]?.[0] ?? '';
    return /^[A-Za-z_]\w*$/.test(previous) && !/^(?:return|case)$/.test(previous);
}

function uncertainScope(source: Segment, tokens: Tokens, macros: ReadonlySet<string>) {
    return /^[ \t]*#/m.test(withoutComments(source.text)) || tokens.some(token =>
        /^(?:switch|typedef|struct|class|goto)$/.test(token[0]) || macros.has(token[0]));
}

export function hlslImplicitAccess(context: MethodContext, offset: number) {
    if (context.method.static || offset <= context.method.body || offset >= context.method.end) return;
    const {text, offset: startOfMethod} = context.segment;
    const cursor = offset - startOfMethod;
    let start = cursor;
    let end = cursor;
    while (start > 0 && /\w/.test(text[start - 1])) start--;
    while (end < text.length && /\w/.test(text[end])) end++;
    const clean = cleanHlsl(text);
    const name = text.slice(start, end);
    if (name && (!/^[A-Za-z_]\w*$/.test(name) || clean.slice(start, end) !== name)) return;
    const tokens = hlslTokens(clean);
    if (uncertainScope(context.segment, tokens, new Set())) return;
    const after = tokens.findIndex(token => token.index >= start);
    if (name) {
        if (tokens[after]?.index !== start || !unqualified(tokens, after) || tokens[after + 1]?.[0] === '(') return;
        const probe = hlslLocalProbe(context.segment)(name, startOfMethod + start);
        if (probe.nonValue || (!probe.declaration && declarationLike(tokens, after))) return;
        return {name, prefix: text.slice(start, cursor), start: startOfMethod + start, end: startOfMethod + end,
            shadowed: Boolean(probe.declaration)};
    }
    if (['.', '->', '::'].includes(tokens[(after < 0 ? tokens.length : after) - 1]?.[0])) return;
    return {name, prefix: '', start: offset, end: offset, shadowed: false};
}

export function hlslImplicitSites(source: Segment, owner: HlslStruct, name: string,
    macros: ReadonlySet<string>, newName?: string) {
    const sites: {start: number; end: number; unresolved: boolean}[] = [];
    let unsafe = false;
    let conflict = false;
    for (const method of owner.methods ?? []) {
        const segment = methodSource(source, method);
        const tokens = hlslTokens(cleanHlsl(segment.text));
        if (newName && tokens.some((token, index) => token[0] === newName && unqualified(tokens, index))) conflict = true;
        if (method.static) continue;
        const unresolved = uncertainScope(segment, tokens, macros);
        unsafe ||= unresolved;
        const probeAt = hlslLocalProbe(segment);
        for (const [index, token] of tokens.entries()) {
            const start = segment.offset + token.index;
            if (start <= method.body || token[0] !== name || !unqualified(tokens, index) || tokens[index + 1]?.[0] === '(')
                continue;
            const probe = probeAt(name, start);
            const uncertain = unresolved || (!probe.declaration && !probe.nonValue && declarationLike(tokens, index));
            if (uncertain || (!probe.declaration && !probe.nonValue)) sites.push({start, end: start + name.length, unresolved: uncertain});
        }
    }
    return {sites, unsafe, conflict};
}
