import {hlslRawTypeArgument} from './hlslResources';
import {hlslNumericLiteral, hlslNumericShape} from './hlslNumericTypes';

export const hlslIdentifier = /^[A-Za-z_]\w*$/;

export interface HlslExpressionToken {
    text: string;
    start: number;
    end: number;
}

export interface HlslExpression {
    kind: 'literal' | 'name' | 'group' | 'cast' | 'constructor' | 'call' |
        'index' | 'member' | 'unary' | 'binary' | 'conditional';
    text: string;
    start: number;
    end: number;
    children: HlslExpression[];
    operator?: HlslExpressionToken;
    nameStart?: number;
    typeArgument?: {type: string; start: number};
}

const lexemes = /"(?:\\.|[^"\\\r\n])*"|[A-Za-z_]\w*|0[xX][\da-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[uUlLhHfF]*|::|->|\+\+|--|(?:<<|>>|[-+*/%&|^])=|&&|\|\||==|!=|<=|>=|<<|>>|\S/g;
const priority: ReadonlyMap<string, number> = new Map([
    ['||', 1], ['&&', 2], ['|', 3], ['^', 4], ['&', 5], ['==', 6], ['!=', 6],
    ['<', 7], ['<=', 7], ['>', 7], ['>=', 7], ['<<', 8], ['>>', 8],
    ['+', 9], ['-', 9], ['*', 10], ['/', 10], ['%', 10]
]);

export function hlslExpressionTokens(text: string, offset: number): HlslExpressionToken[] {
    return [...text.matchAll(lexemes)].map(match => ({
        text: match[0], start: offset + match.index, end: offset + match.index + match[0].length
    }));
}

export function hlslExpressionTypeToken(tokens: readonly HlslExpressionToken[], index: number) {
    const head = tokens[index]?.text;
    if (!head) return;
    if ((head === 'vector' || head === 'matrix') && tokens[index + 1]?.text === '<') {
        for (let end = index + 2; end <= index + 7 && end < tokens.length; end++) {
            const word = tokens[end].text;
            if (word === '>') {
                const type = tokens.slice(index, end + 1).map(token => token.text).join('');
                if (hlslNumericShape(type)) return {type, next: end + 1};
                return;
            }
            if (word !== ',' && !hlslIdentifier.test(word) && !/^[1-4]$/.test(word)) return;
        }
        return;
    }
    if (hlslNumericShape(head)) return {type: head, next: index + 1};
}

/** Parse a complete expression and retain the ranges of its subexpressions. */
export function parseHlslExpression(tokens: readonly HlslExpressionToken[], start: number, end: number,
    resolveType?: (type: string, position: number) => string | undefined): HlslExpression | undefined {
    if (end <= start || end - start > 384) return;
    let cursor = start;
    const word = () => cursor < end ? tokens[cursor].text : '';

    function typeAt(index: number) {
        const intrinsic = hlslExpressionTypeToken(tokens, index);
        if (!resolveType) return intrinsic;
        let next = index + (tokens[index]?.text === '::' ? 1 : 0);
        if (!hlslIdentifier.test(tokens[next]?.text ?? '')) return;
        next++;
        while (next + 1 < end && tokens[next].text === '::' && hlslIdentifier.test(tokens[next + 1].text)) next += 2;
        if (tokens[next]?.text === '<') {
            let close = next + 1;
            while (close < Math.min(end, next + 12) && /^(?:[A-Za-z_]\w*|::|,|[2-4])$/.test(tokens[close].text)) close++;
            if (tokens[close]?.text === '>') next = close + 1;
        }
        const type = resolveType(tokens.slice(index, next).map(token => token.text).join(''), tokens[index].start);
        return type ? {type, next} : intrinsic;
    }

    function read(minimum: number, depth: number): HlslExpression | undefined {
        if (depth > 48) return;
        let left = prefix(depth + 1);
        if (!left) return;
        while (cursor < end) {
            const operator = word();
            const operatorToken = tokens[cursor];
            if (operator === '?' && minimum === 0) {
                cursor++;
                const yes = read(0, depth + 1);
                if (!yes || word() !== ':') return;
                cursor++;
                const no = read(0, depth + 1);
                if (!no) return;
                left = {kind: 'conditional', text: operator, start: left.start, end: no.end, operator: operatorToken, children: [left, yes, no]};
                continue;
            }
            const level = priority.get(operator);
            if (level === undefined || level < minimum) break;
            cursor++;
            const right = read(level + 1, depth + 1);
            if (!right) return;
            left = {kind: 'binary', text: operator, start: left.start, end: right.end, operator: operatorToken, children: [left, right]};
        }
        return left;
    }

    function make(kind: HlslExpression['kind'], text: string, first: number, children: HlslExpression[]): HlslExpression {
        return {kind, text, start: first, end: tokens[cursor - 1].end, children};
    }

    function argumentsOf(depth: number) {
        cursor++;
        const args: HlslExpression[] = [];
        if (word() !== ')') {
            for (;;) {
                const argument = read(0, depth + 1);
                if (!argument) return;
                args.push(argument);
                if (word() !== ',') break;
                cursor++;
            }
        }
        if (word() !== ')') return;
        cursor++;
        return args;
    }

    function prefix(depth: number): HlslExpression | undefined {
        if (cursor >= end || depth > 48) return;
        const token = tokens[cursor];
        const item = word();
        if (/^[-+!~]$/.test(item)) {
            cursor++;
            const child = prefix(depth + 1);
            if (child) return make('unary', item, token.start, [child]);
            return;
        }
        let node: HlslExpression;
        if (item === '(') {
            cursor++;
            const cast = typeAt(cursor);
            if (cast && cast.next < end && tokens[cast.next].text === ')' && cast.next + 1 < end) {
                cursor = cast.next + 1;
                const child = prefix(depth + 1);
                if (child) return make('cast', cast.type, token.start, [child]);
                return;
            }
            const child = read(0, depth + 1);
            if (!child || word() !== ')') return;
            cursor++;
            node = make('group', '', token.start, [child]);
        } else if (hlslNumericLiteral(item)) {
            cursor++;
            node = make('literal', item, token.start, []);
        } else if (hlslIdentifier.test(item) || item === '::') {
            const ctor = typeAt(cursor);
            if (ctor && ctor.next < end && tokens[ctor.next].text === '(') {
                cursor = ctor.next;
                const args = argumentsOf(depth);
                if (!args) return;
                node = make('constructor', ctor.type, token.start, args);
            } else {
                const first = cursor;
                if (item === '::') cursor++;
                if (!hlslIdentifier.test(word())) return;
                cursor++;
                while (word() === '::' && cursor + 1 < end && hlslIdentifier.test(tokens[cursor + 1].text)) cursor += 2;
                node = make('name', tokens.slice(first, cursor).map(part => part.text).join(''), token.start, []);
                if (cursor - first > 1) node.nameStart = tokens[cursor - 1].start;
            }
        } else return;

        while (cursor < end) {
            const next = word();
            if (next === '.') {
                cursor++;
                const member = word();
                if (!hlslIdentifier.test(member)) return;
                const selector = tokens[cursor];
                cursor++;
                node = make('member', member, node.start, [node]);
                node.operator = selector;
                const generic = hlslRawTypeArgument(index => index < end ? tokens[index]?.text ?? '' : '', cursor);
                if (generic) {
                    node.typeArgument = {type: generic.type, start: tokens[cursor + 1].start};
                    cursor = generic.next;
                }
            } else if (next === '[') {
                cursor++;
                const index = read(0, depth + 1);
                if (!index || word() !== ']') return;
                cursor++;
                node = make('index', '', node.start, [node, index]);
            } else if (next === '(') {
                const args = argumentsOf(depth);
                if (!args) return;
                node = make('call', '', node.start, [node, ...args]);
            } else break;
        }
        return node;
    }

    const node = read(0, 0);
    if (cursor === end) return node;
}
