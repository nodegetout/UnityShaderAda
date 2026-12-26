import {hlslExpressionTokens, hlslExpressionTypeToken, hlslIdentifier, parseHlslExpression, type HlslExpression} from './hlslExpression';
import {scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslNumericShape, hlslSwizzle, type HlslNumericShape} from './hlslNumericTypes';
import {hlslRefactorArgumentReader} from './hlslRefactorArguments';
import type {HlslSource} from './hlslRefactorMacros';
import {cleanHlsl} from './hlslSignatures';
import {withoutComments, type Segment} from './shader';
import {hlslLocalProbe, hlslVisibleSymbolLookup} from './sourceSymbols';

interface Span { start: number; end: number }
interface NumericValue {
    type: string;
    base: string;
    shape: HlslNumericShape;
    rank: number;
    fixed: boolean;
    aliasSensitive?: true;
}
interface Statement {
    anchor: number;
    expression: HlslExpression;
    destination?: string;
    writes?: string;
    terminal: boolean;
}
interface Occurrence { node: HlslExpression; statement: Statement; type: string }
interface Extraction {
    name: string;
    insertion: {start: number; text: string};
    replacements: (Span & {text: string})[];
}

const delimiters: Record<string, string> = {'(': ')', '[': ']', '{': '}'};
const control = /^(?:if|else|for|while|do|switch|case|default|break|continue|discard|goto)$/;
const assign = /^(?:=|[-+*/%&|^]=|<<=|>>=)$/;
const floating = /^(?:float|double)$/;
const integer = /^(?:int|uint)$/;
const orderedComparison = /^(?:<|<=|>|>=)$/;
const comparison = /^(?:<|<=|>|>=|==|!=)$/;
const logical = /^(?:&&|\|\|)$/;

function numeric(type: string, rank = 0, fixed = true): NumericValue | undefined {
    const shape = hlslNumericShape(type);
    if (!shape) return;
    const base = /<(\w+)/.exec(type)?.[1] ?? (/^(?:vector|matrix)$/.test(type) ? 'float' : type.replace(/[1-4](?:x[1-4])?$/, ''));
    return {type, base, shape, rank, fixed};
}

function componentType(base: string, length: number) {
    return length === 1 ? base : base + String(length);
}

function literal(text: string) {
    if (text === 'true' || text === 'false') return numeric('bool');
    if (/^0x/i.test(text) && !/[uU]$/.test(text)) {
        if (!/^[\da-f]+$/i.test(text.slice(2)) || Number(text) > 0x7fffffff) return;
        return numeric('int', 0, false);
    }
    if (/^(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+)[uU]$/.test(text) && Number(text.slice(0, -1)) <= 0xffffffff)
        return numeric('uint');
    if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fF]$/.test(text)) return numeric('float');
    if (/^(?:\d*\.\d+|\d+\.)(?:[eE][+-]?\d+)?$|^\d+[eE][+-]?\d+$/.test(text))
        return numeric('float', 0, false);
    if (/^\d+$/.test(text) && Number(text) <= 0x7fffffff) return numeric('int', 0, false);
}

function sameShape(left: NumericValue, right: NumericValue) {
    return left.shape.kind === right.shape.kind && left.shape.rows === right.shape.rows && left.shape.columns === right.shape.columns;
}

/** Find extraction sites that keep the original type, binding and evaluation scope. */
export function extractHlslLocal(segment: Segment, selection: Span, sources: readonly HlslSource[],
    macros: ReadonlySet<string>, physicalLineSensitive = false, aliases: ReadonlySet<string> = new Set()): Extraction[] {
    if (selection.end <= selection.start || selection.end - selection.start > 2048) return [];
    const scan = scanHlslFunctionBindings(segment);
    if (!scan.balanced) return [];
    const definition = scan.declarations.find(declaration => !declaration.qualified && declaration.definition &&
        selection.start > declaration.definition.body && selection.end < declaration.definition.end)?.definition;
    if (!definition || definition.end - definition.start > 32768) return [];
    const {start: offset, end, body} = definition;
    const text = segment.text.slice(offset - segment.offset, end - segment.offset);
    const fn = {offset, text};
    const clean = cleanHlsl(text, true);
    if (/\b(?:precise|volatile|goto|asm|struct|class|typedef)\b/.test(clean) ||
        /^[ \t]*#|\\(?:\r\n|\r|\n)/m.test(withoutComments(text))) return [];
    const tokens = hlslExpressionTokens(clean, offset);
    if (tokens.length > 4096 || tokens.some(token => macros.has(token.text))) return [];
    const token = (index: number) => tokens[index]?.text ?? '';
    const closes = new Map<number, number>();
    const opens = new Map<number, number>();
    const stack: number[] = [];
    for (const [index, item] of tokens.entries()) {
        if (delimiters[item.text]) stack.push(index);
        else if (item.text === delimiters[token(stack.at(-1)!)]) {
            const open = stack.pop()!;
            closes.set(open, index);
            opens.set(index, open);
        }
    }
    if (stack.length) return [];
    const outer = tokens.findIndex(item => item.start === body);
    function blockControl(open: number) {
        const condition = token(open - 1) === ')' ? opens.get(open - 1) : undefined;
        return condition === undefined ? '' : token(condition - 1);
    }
    function isBlock(open: number) {
        if (open === outer) return true;
        const prior = token(open - 1);
        if (['{', '}', ';', 'else', 'do'].includes(prior)) return true;
        if (prior === ':') {
            for (let label = open - 2; label > outer && !/^[{};]$/.test(token(label)); label--) {
                if (token(label) === 'case' || token(label) === 'default') return true;
            }
        }
        return /^(?:if|for|while|switch)$/.test(blockControl(open));
    }

    let block = outer;
    for (const [open, close] of closes) {
        if (open > block && token(open) === '{' && isBlock(open) &&
            tokens[open].end <= selection.start && selection.end <= tokens[close].start) block = open;
    }
    const limit = closes.get(block);
    if (limit === undefined || blockControl(block) === 'switch') return [];

    const lookup = hlslVisibleSymbolLookup([fn]);
    const probe = hlslLocalProbe(fn);
    const readArgument = hlslRefactorArgumentReader(sources, macros);
    const types = new Map<HlslExpression, NumericValue | undefined>();
    const typeAlias = (type: string) => (type.match(/\w+/g) ?? []).some(name => aliases.has(name));
    function inferred(type: string, fixed: boolean, inputs: readonly NumericValue[] = []) {
        const aliasSensitive = typeAlias(type) || inputs.some(input => input.aliasSensitive || typeAlias(input.type));
        const result = numeric(type, 0, fixed && !aliasSensitive);
        return result && aliasSensitive ? {...result, aliasSensitive: true as const} : result;
    }
    function typeOf(node: HlslExpression): NumericValue | undefined {
        if (types.has(node)) return types.get(node);
        const type = infer(node);
        types.set(node, type);
        return type;
    }

    function infer(node: HlslExpression): NumericValue | undefined {
        if (node.kind === 'literal') {
            const value = literal(node.text);
            return value && inferred(value.type, value.fixed);
        }
        if (node.kind === 'name') {
            const symbol = lookup(node.text, node.start);
            if (symbol?.value && !symbol.value.ambiguous && probe(node.text, node.start).declaration)
                return numeric(symbol.detail, symbol.value.arrayRank);
            return;
        }
        if (node.kind === 'call') return;
        const arguments_ = node.children.map(typeOf);
        if (!arguments_.every((value): value is NumericValue => Boolean(value && value.rank >= 0))) return;
        const [left, right, last] = arguments_;
        if (node.kind === 'group') return left;
        if (node.kind === 'index') {
            if (right.rank || right.shape.kind !== 'scalar' || !integer.test(right.base)) return;
            if (left.rank) return {...left, rank: left.rank - 1};
            if (left.shape.kind === 'vector') return inferred(left.base, left.fixed, [left]);
            if (left.shape.kind === 'matrix') return inferred(left.base + String(left.shape.columns), left.fixed, [left]);
            return;
        }
        if (arguments_.some(value => value.rank)) return;
        if (node.kind === 'cast') return numeric(node.text);
        if (node.kind === 'constructor') {
            const destination = numeric(node.text);
            const supplied = arguments_.reduce((sum, value) => sum + value.shape.rows * value.shape.columns, 0);
            if (destination && supplied === destination.shape.rows * destination.shape.columns) return destination;
            return;
        }
        if (node.kind === 'member') {
            const lanes = hlslSwizzle(left.shape, node.text);
            if (typeof lanes !== 'string') return inferred(componentType(left.base, lanes.length), left.fixed, [left]);
            return;
        }
        if (node.kind === 'unary') {
            if (node.text === '!' && left.shape.kind !== 'matrix')
                return inferred(left.shape.kind === 'vector' ? 'bool' + String(left.shape.columns) : 'bool', true);
            if (node.text === '~' ? integer.test(left.base) : (integer.test(left.base) || floating.test(left.base)))
                return inferred(left.type, left.fixed, [left]);
            return;
        }
        if (node.kind === 'conditional') {
            if (left.base === 'bool' && left.shape.kind === 'scalar' && sameShape(right, last) && right.base === last.base)
                return inferred(right.type, right.fixed || last.fixed, [right, last]);
            return;
        }
        const shape = left.shape.kind === 'scalar' ? right.shape : left.shape;
        if (!sameShape(left, right) && left.shape.kind !== 'scalar' && right.shape.kind !== 'scalar') return;
        const bitwise = /^(&|\||\^|<<|>>|%)$/.test(node.text);
        let base = left.base;
        if (left.base !== right.base) {
            if (bitwise || logical.test(node.text) || ![left.base, right.base].every(value =>
                floating.test(value) || integer.test(value))) return;
            if (left.base === 'double' || right.base === 'double') base = 'double';
            else if (left.base === 'float' || right.base === 'float') base = 'float';
            else return;
        }
        if (logical.test(node.text) || comparison.test(node.text)) {
            if (shape.kind === 'matrix' || (orderedComparison.test(node.text) && left.base === 'bool')) return;
            return inferred(shape.kind === 'vector' ? 'bool' + String(shape.columns) : 'bool', true);
        }
        if (integer.test(base) || (!bitwise && floating.test(base))) {
            const result = left.shape.kind === 'scalar' && right.shape.kind !== 'scalar' ? right : left;
            const size = shape.kind === 'matrix' ? `${shape.rows}x${shape.columns}` :
                shape.kind === 'vector' ? String(shape.columns) : '';
            const promoted = result.base === base ? result.type : base + size;
            return inferred(promoted, arguments_.some(value => value.base === base && value.fixed), [left, right]);
        }
    }

    function lvalueRoot(node: HlslExpression | undefined): string | undefined {
        if (!node) return;
        if (node.kind === 'name') return node.text;
        if (node.kind === 'member' || node.kind === 'group') return lvalueRoot(node.children[0]);
        if (node.kind === 'index' && typeOf(node.children[1])) return lvalueRoot(node.children[0]);
    }

    function statement(first: number, semi: number): Statement | undefined {
        const head = token(first);
        if (control.test(head)) return;
        if (head === 'return') {
            const expression = parseHlslExpression(tokens, first + 1, semi);
            if (expression) return {anchor: tokens[first].start, expression, terminal: true};
            return;
        }
        for (let index = first; index < semi; index = (closes.get(index) ?? index) + 1) {
            if (!assign.test(token(index))) continue;
            const declaration = hlslExpressionTypeToken(tokens, head === 'const' ? first + 1 : first);
            const initializes = token(index) === '=' && declaration?.next === index - 1 && hlslIdentifier.test(token(index - 1));
            const writes = initializes ? token(index - 1) : lvalueRoot(parseHlslExpression(tokens, first, index));
            const expression = writes && parseHlslExpression(tokens, index + 1, semi);
            if (writes && expression) return {anchor: tokens[first].start, writes, expression,
                destination: initializes ? declaration.type : undefined, terminal: false};
            return;
        }
        const expression = parseHlslExpression(tokens, first, semi);
        if (expression?.kind === 'call') return {anchor: tokens[first].start, expression, terminal: false};
    }

    const statements: (Statement | undefined)[] = [];
    for (let first = block + 1; first < limit;) {
        let cursor = first;
        while (cursor < limit && token(cursor) !== ';' && !(token(cursor) === '{' && isBlock(cursor)))
            cursor = (closes.get(cursor) ?? cursor) + 1;
        if (cursor >= limit) break;
        statements.push(token(cursor) === ';' ? statement(first, cursor) : undefined);
        first = (closes.get(cursor) ?? cursor) + 1;
    }

    const content = (span: Span) => text.slice(span.start - offset, span.end - offset);
    const declarator = (node: HlslExpression) => probe(node.text, node.start).declaration?.start;
    const dependencies = (node: HlslExpression): HlslExpression[] =>
        node.kind === 'name' ? [node] : node.children.flatMap(dependencies);
    type ExpressionKey = [string, string, number | undefined, ExpressionKey[]];
    const key = (node: HlslExpression): ExpressionKey =>
        [node.kind, node.text, node.kind === 'name' ? declarator(node) : undefined, node.children.map(key)];

    function occurrences(stmt: Statement) {
        const matches: Occurrence[] = [];
        function visit(node: HlslExpression) {
            const value = typeOf(node);
            const type = value && !value.rank && (value.fixed ? value.type : node === stmt.expression ? stmt.destination : undefined);
            if (type && withoutComments(content(node)) === content(node) &&
                dependencies(node).every(name => declarator(name) === probe(name.text, stmt.anchor).declaration?.start))
                matches.push({node, statement: stmt, type});
            for (const [index, child] of node.children.entries()) {
                const [callee] = node.children;
                if (node.kind === 'conditional' && index !== 0) continue;
                if (node.kind === 'binary' && logical.test(node.text) && index !== 0) continue;
                if (node.kind === 'call' && (index === 0 || callee.kind !== 'name' ||
                    !readArgument(callee.text, node.children.length - 1, index - 1))) continue;
                if (!node.children.every((sibling, position) => position === index ||
                    (node.kind === 'call' && position === 0) || typeOf(sibling))) continue;
                visit(child);
            }
        }
        visit(stmt.expression);
        return matches;
    }

    const raw = content(selection);
    const trimmed = raw.trim();
    const start = selection.start + raw.indexOf(trimmed);
    const finish = start + trimmed.length;
    if (!trimmed) return [];
    const selectedIndex = statements.findIndex(stmt => stmt && stmt.expression.start <= start && finish <= stmt.expression.end);
    const current = statements[selectedIndex];
    const selected = current && occurrences(current).find(({node}) => node.start === start && node.end === finish);
    if (!selected) return [];
    const type = selected.type;
    const owned = new Set(hlslExpressionTokens(cleanHlsl(segment.text), segment.offset).map(item => item.text));
    let name = 'extractedValue';
    for (let ordinal = 2; owned.has(name) || macros.has(name); ordinal++) name = `extractedValue${ordinal}`;
    const lineSensitive = physicalLineSensitive ||
        [segment, ...sources].some(source => /\b__LINE__\b/.test(withoutComments(source.text)));
    const lines = /\r\n|\r|\n/g;
    const eol = text.match(lines)?.[0] ?? '\n';
    const expression = lineSensitive ? trimmed.replace(lines, ' ') : trimmed;

    function plan(matches: readonly Occurrence[]): Extraction {
        const anchor = matches[0].statement.anchor;
        const prefix = text.slice(0, anchor - offset);
        const indent = prefix.slice(Math.max(prefix.lastIndexOf('\r'), prefix.lastIndexOf('\n')) + 1);
        const separator = !lineSensitive && /^[ \t]*$/.test(indent) ? eol + indent : ' ';
        return {name, insertion: {start: anchor, text: `const ${type} ${name} = ${expression};${separator}`},
            replacements: matches.map(({node}) => ({start: node.start, end: node.end,
                text: name + (lineSensitive ? (content(node).match(lines) ?? []).join('') : '')}))};
    }

    const selectionKey = JSON.stringify(key(selected.node));
    const referenced = new Set(dependencies(selected.node).map(node => node.text));
    const safeBetween = (stmt: Statement | undefined) =>
        stmt && typeOf(stmt.expression) && (!stmt.writes || !referenced.has(stmt.writes));
    let first = selectedIndex;
    let last = selectedIndex;
    if (safeBetween(current)) {
        while (first > 0 && safeBetween(statements[first - 1]) && !statements[first - 1]?.terminal) first--;
        while (!statements[last]?.terminal && safeBetween(statements[last + 1])) last++;
    }
    const matches = statements.slice(first, last + 1).flatMap(stmt => stmt ? occurrences(stmt) : [])
        .filter(occurrence => occurrence.type === type && JSON.stringify(key(occurrence.node)) === selectionKey)
        .sort((a, b) => a.node.start - b.node.start);
    return matches.length > 1 ? [plan([selected]), plan(matches)] : [plan([selected])];
}
