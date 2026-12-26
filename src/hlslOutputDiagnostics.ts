import {hlslCallArityMatches, scanHlslDirectives, scanHlslFunctionBindings} from './hlslFunctionBindings';
import type {HlslMemberSource} from './hlslMemberBindings';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments, type Segment} from './shader';
import {visibleSourceSymbols, type SourceSymbol} from './sourceSymbols';

interface Span { start: number; end: number }

const intrinsicOutputs = new Map<string, readonly boolean[]>([
    ['sincos', [false, true, true]],
    ['modf', [false, true]],
    ['frexp', [false, true]],
]);
const identifier = /^[A-Za-z_]\w*$/;
const path = /^([A-Za-z_]\w*)((?:\s*(?:\.\s*[A-Za-z_]\w*|\[[^\[\]{};]+\]))*)$/;
const scalar = '(?:bool|int|uint|dword|float|half|fixed|double|min16float|min10float|min16int|min12int|min16uint|float16_t|int16_t|uint16_t|int64_t|uint64_t)';
const numeric = new RegExp('^' + scalar + '(?:[1-4](?:x[1-4])?)?$');
const vector = new RegExp('^(?:' + scalar + '([1-4])|vector<' + scalar + ',([1-4])>)$');
const literal = /^(?:true|false|[+-]?\s*(?:0[xX][0-9a-fA-F]+[uUlL]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[uUlLhHfF]*))$/;

type Tokens = ReturnType<typeof hlslTokens>;

function closer(tokens: Tokens, open: number): number | undefined {
    const depth: string[] = [];
    for (let i = open; i < tokens.length; i++) {
        const token = tokens[i][0];
        if (token === '(' || token === '[' || token === '{') depth.push(token === '(' ? ')' : token === '[' ? ']' : '}');
        if (token === ')' || token === ']' || token === '}') {
            if (depth.pop() !== token) return;
            if (!depth.length) return i;
        }
    }
}

function temporaryExpression(tokens: Tokens, text: string) {
    const first = tokens[0]?.[0];
    const second = tokens[1]?.[0];
    if (first && identifier.test(first) && second === '(' && closer(tokens, 1) === tokens.length - 1) return true;
    if (first === '(' && second && numeric.test(second) && tokens[2]?.[0] === ')' && tokens.length > 3) return true;
    if (first && /^[!~+-]$/.test(first) &&
        !((first === '+' || first === '-') && second === first && tokens[1].index === tokens[0].index + 1)) return true;

    let arithmetic = false;
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        const word = token[0];
        if (word === '(' || word === '[' || word === '{') {
            const close = closer(tokens, index);
            if (close === undefined) return false;
            index = close;
        } else if (/^[=?:,<>]$/.test(word)) return false;
        else if (index > 0 && index + 1 < tokens.length && /^[+*/%-]$/.test(word) &&
            !['++', '--', '+=', '-=', '*=', '/=', '%='].includes(text.slice(token.index, token.index + 2)) &&
            !['++', '--'].includes(text.slice(token.index - 1, token.index + 1))) arithmetic = true;
    }
    return arithmetic;
}

function nonWritable(raw: string, resolve: (name: string) => SourceSymbol | undefined, macros: ReadonlySet<string>) {
    let text = cleanHlsl(raw, true).trim();
    let tokens = hlslTokens(text);
    if (tokens.length > 128 || tokens.some(token => macros.has(token[0]))) return;
    while (tokens[0]?.[0] === '(' && closer(tokens, 0) === tokens.length - 1) {
        text = text.slice(1, -1).trim();
        tokens = hlslTokens(text);
    }
    if (literal.test(text) || /^"(?:\\.|[^"\\])*"$/.test(text)) return 'a literal';
    const member = path.exec(text);
    if (member) {
        const [, root, tail] = member;
        const value = resolve(root);
        if (!value?.value || macros.has(value.detail)) return;
        if (value.value.readOnly && !macros.has('const') && (!tail || numeric.test(value.detail))) return 'read-only';
        const swizzle = /^\s*\.\s*([xyzw]{2,4}|[rgba]{2,4})$/.exec(tail)?.[1];
        const dimension = vector.exec(value.detail);
        if (!value.value.arrayRank && dimension && swizzle) {
            const components = /^[xyzw]/.test(swizzle) ? 'xyzw' : 'rgba';
            const count = Number(dimension[1] ?? dimension[2]);
            if ([...swizzle].every(component => components.indexOf(component) < count) &&
                new Set(swizzle).size < swizzle.length) return 'a swizzle with repeated components';
        }
        return;
    }
    if (temporaryExpression(tokens, text)) return 'a temporary expression';
}

export function hlslOutputArgumentIssues(program: readonly Segment[], active: HlslMemberSource,
    sources: readonly HlslMemberSource[], inheritedMacros: ReadonlySet<string> = new Set()) {
    const scanned = sources.map(source => ({source, scan: scanHlslFunctionBindings(source),
        uncertain: source.uncertain ?? scanHlslDirectives(source).ranges}));
    if (scanned.some(({scan, source}) => !scan.balanced || scan.includes.some(include => !include.specifier || include.conditional) ||
        /\\(?:\r\n|\r|\n)/.test(withoutComments(source.text)))) return [];
    const current = scanned.find(({source}) => source === active);
    if (!current) return [];
    const macros = new Set([...inheritedMacros, ...scanned.flatMap(({scan}) => scan.macroNames)]);
    if (macros.has('out') || macros.has('inout')) return [];
    const issues: (Span & {message: string})[] = [];
    const overlaps = (ranges: readonly Span[], start: number, end: number) =>
        ranges.some(range => range.start < end && start < range.end);
    const macroArguments = current.scan.calls.filter(call => macros.has(call.name)).flatMap(call => call.arguments);

    for (const call of current.scan.calls) {
        if (call.qualified || call.conditional || macros.has(call.name) ||
            overlaps(current.uncertain, call.start, call.arguments.at(-1)?.end ?? call.end) ||
            overlaps(macroArguments, call.start, call.end) ||
            scanned.some(({scan}) => scan.uncertainNames.includes(call.name))) continue;
        const matching = scanned.flatMap(({scan, uncertain}) => scan.declarations.filter(declaration => declaration.name === call.name)
            .map(declaration => ({declaration, uncertain})));
        const viable = matching.filter(({declaration}) => hlslCallArityMatches(declaration, call.arguments.length));
        if (viable.some(({declaration, uncertain}) => declaration.qualified || declaration.conditional ||
            overlaps(uncertain, declaration.start, declaration.end))) continue;
        const builtin = matching.length ? undefined : intrinsicOutputs.get(call.name);
        if (!viable.length && builtin?.length !== call.arguments.length) continue;
        const visible = visibleSourceSymbols(program, call.start);
        if (visible.some(symbol => symbol.name === call.name && symbol.kind !== 'function')) continue;
        for (const [index, argument] of call.arguments.entries()) {
            const modes = viable.map(({declaration}) => declaration.parameters[index].qualifier);
            if (builtin ? !builtin[index] : !modes.every(mode => mode === 'out' || mode === 'inout')) continue;
            const reason = nonWritable(active.text.slice(argument.start - active.offset, argument.end - active.offset), name => {
                const local = visible.find(symbol => symbol.name === name);
                const matches = local ? scanned.filter(({source}) => source.uri === active.uri && source.offset === local.value?.segmentOffset)
                    .map(({uncertain}) => ({symbol: local, uncertain})) : scanned.filter(({source}) => source.uri !== active.uri && source.text.includes(name))
                    .flatMap(({source, uncertain}) => visibleSourceSymbols([source], source.offset + source.text.length + 1)
                        .filter(symbol => symbol.name === name && symbol.value).map(symbol => ({symbol, uncertain})));
                if (matches.length !== 1) return;
                const {symbol, uncertain} = matches[0];
                const value = symbol.value;
                if (value && !value.ambiguous && !overlaps(uncertain, value.declarationStart, value.declarationStart + name.length))
                    return symbol;
            }, macros);
            if (!reason) continue;
            const mode = builtin ? 'out' : modes.every(value => value === modes[0]) ? modes[0] : 'output';
            issues.push({start: argument.start, end: argument.end,
                message: `Argument ${index + 1} of ${call.name} must be writable for its ${mode} parameter (${reason}).`});
        }
    }
    return issues.sort((left, right) => left.start - right.start);
}
