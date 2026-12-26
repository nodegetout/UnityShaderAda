import {hlslCallArityMatches, scanHlslDirectives, scanHlslFunctionBindings, type HlslConstructorCall} from './hlslFunctionBindings';
import {bindHlslMember, type HlslMemberSource} from './hlslMemberBindings';
import {hlslMemberAccess} from './hlslMembers';
import {hlslNumericLiteral, hlslNumericShape, hlslSwizzle, type HlslNumericShape} from './hlslNumericTypes';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';
import {hlslVisibleSymbolLookup, visibleSourceSymbols, type SourceSymbol} from './sourceSymbols';

interface Span { start: number; end: number }
interface NumericValue { shape: HlslNumericShape; rank: number }

const scalar: HlslNumericShape = {kind: 'scalar', rows: 1, columns: 1};
const components = (shape: HlslNumericShape) => shape.rows * shape.columns;
const identifier = /^[A-Za-z_]\w*$/;

function vector(length: number): HlslNumericShape {
    return length === 1 ? scalar : {kind: 'vector', rows: 1, columns: length};
}

function typedValue(type: string, macros: ReadonlySet<string>, rank?: number): NumericValue | undefined {
    const firstBracket = type.indexOf('[');
    const base = firstBracket < 0 ? type : type.slice(0, firstBracket);
    if (hlslTokens(base).some(token => macros.has(token[0]))) return;
    const shape = hlslNumericShape(base);
    if (!shape) return;
    if (rank === undefined) {
        rank = 0;
        let depth = 0;
        if (firstBracket >= 0) for (const character of type.slice(firstBracket)) {
            if (character === '[' && depth++ === 0) rank++;
            else if (character === ']') depth--;
        }
    }
    if (rank >= 0) return {shape, rank};
}

interface NumericIssue extends Span {
    code: 'hlsl-constructor-components' | 'hlsl-invalid-swizzle';
    message: string;
}

export function hlslNumericIssues(program: readonly Segment[], active: HlslMemberSource,
    sources: readonly HlslMemberSource[], inheritedMacros: ReadonlySet<string> = new Set()): NumericIssue[] {
    const scan = scanHlslFunctionBindings(active);
    if (!scan.balanced) return [];
    const clean = cleanHlsl(active.text, true);
    if (!scan.constructors.length && !/\.\s*[A-Za-z_]/.test(clean)) return [];
    const groups = sources.map(source => ({source, parsed: source === active ? scan : scanHlslFunctionBindings(source),
        uncertain: source.uncertain ?? scanHlslDirectives(source).ranges}));
    if (groups.some(({source, parsed}) => parsed.includes.some(include => !include.specifier || include.conditional) ||
        /\\(?:\r\n|\r|\n)/.test(cleanHlsl(source.text)))) return [];
    const current = groups.find(group => group.source === active);
    if (!current) return [];
    const macros = new Set([...inheritedMacros, ...groups.flatMap(group => group.parsed.macroNames)]);
    const macroArguments = [...scan.calls, ...scan.constructors].filter(call => macros.has(call.name)).flatMap(call => call.arguments);
    const constructed = new Map(scan.constructors.map(call => [call.start, call]));
    const calls = new Map(scan.calls.map(call => [call.start, call]));
    const known = new Map<number, HlslNumericShape | undefined>();
    const issues: NumericIssue[] = [];
    const visibleSymbol = hlslVisibleSymbolLookup(program);
    const exports = new Map<HlslMemberSource, ReadonlyMap<string, SourceSymbol>>();
    const overlaps = (ranges: readonly Span[], start: number, end: number) =>
        ranges.some(range => range.start < end && start < range.end);

    function exportedSymbol(source: HlslMemberSource, name: string) {
        if (!exports.has(source)) {
            const names = visibleSourceSymbols([source], source.offset + source.text.length + 1);
            exports.set(source, new Map(names.map(symbol => [symbol.name, symbol])));
        }
        const symbol = exports.get(source)?.get(name);
        return symbol?.value ? symbol : undefined;
    }

    function symbolAt(name: string, offset: number) {
        const local = visibleSymbol(name, offset);
        const matches = local ? groups.filter(({source}) => source.uri === active.uri && source.offset === local.value?.segmentOffset)
            .map(({uncertain}) => ({symbol: local, uncertain})) : groups.filter(({source}) => source.uri !== active.uri && source.text.includes(name))
            .flatMap(({source, uncertain}) => {
                const symbol = exportedSymbol(source, name);
                return symbol ? [{symbol, uncertain}] : [];
            });
        if (matches.length !== 1) return;
        const {symbol, uncertain} = matches[0];
        const declaration = symbol.value;
        if (declaration && !declaration.ambiguous &&
            !overlaps(uncertain, declaration.declarationStart, declaration.declarationStart + name.length))
            return typedValue(symbol.detail, macros, declaration.arrayRank);
    }

    function functionShape(start: number, end: number) {
        const call = calls.get(start);
        if (!call || call.close !== end || call.qualified || call.conditional) return;
        const named = groups.filter(({source}) => source.text.includes(call.name));
        if (named.some(({parsed}) => !parsed.balanced || parsed.uncertainNames.includes(call.name))) return;
        const candidates = named.flatMap(({parsed, uncertain}) => parsed.declarations
            .filter(declaration => declaration.name === call.name && hlslCallArityMatches(declaration, call.arguments.length))
            .map(declaration => ({declaration, uncertain})));
        const type = candidates[0]?.declaration.returnType;
        if (type && candidates.every(({declaration, uncertain}) => declaration.returnType === type &&
            !declaration.qualified && !declaration.conditional && !overlaps(uncertain, declaration.start, declaration.end)))
            return typedValue(type, macros);
    }

    function valueAt(from: number, to: number, depth: number): NumericValue | undefined {
        if (depth > 16 || to - from > 2048) return;
        const part = clean.slice(from - active.offset, to - active.offset);
        const text = part.trim();
        const start = from + part.indexOf(text);
        const end = start + text.length;
        const tokens = hlslTokens(text);
        if (!tokens.length || tokens.length > 256 || tokens.some(token => macros.has(token[0]))) return;
        if (hlslNumericLiteral(text)) return {shape: scalar, rank: 0};
        if (identifier.test(text)) return symbolAt(text, start);
        const constructor = constructed.get(start);
        if (constructor?.close === end) {
            const shape = check(constructor, depth + 1);
            return shape && {shape, rank: 0};
        }
        const returned = functionShape(start, end);
        if (returned) return returned;
        const first = tokens[0];
        const last = tokens.at(-1)!;
        if (first[0] === '(') {
            let depthInParens = 0;
            const close = tokens.find(token => {
                if (token[0] === '(') depthInParens++;
                return token[0] === ')' && --depthInParens === 0;
            });
            if (close === last) return valueAt(start + 1, end - 1, depth + 1);
            if (close) {
                const cast = hlslNumericShape(text.slice(1, close.index).replace(/\s/g, ''));
                if (cast && valueAt(start + close.index + 1, end, depth + 1)) return {shape: cast, rank: 0};
            }
        }
        if (last[0] === ']') {
            let depthInIndex = 0;
            for (let index = tokens.length - 1; index >= 0; index--) {
                const token = tokens[index];
                if (token[0] === ']') depthInIndex++;
                if (token[0] !== '[' || --depthInIndex) continue;
                const base = valueAt(start, start + token.index, depth + 1);
                if (!base) return;
                if (base.rank) return {...base, rank: base.rank - 1};
                if (base.shape.kind === 'matrix') return {shape: vector(base.shape.columns), rank: 0};
                if (base.shape.kind === 'vector') return {shape: scalar, rank: 0};
                return;
            }
        }
        const dot = tokens.at(-2);
        if (dot?.[0] === '.' && identifier.test(last[0])) {
            const base = valueAt(start, start + dot.index, depth + 1);
            if (base && !base.rank) {
                const lanes = hlslSwizzle(base.shape, last[0]);
                if (typeof lanes !== 'string') return {shape: vector(lanes.length), rank: 0};
                return;
            }
            const access = hlslMemberAccess(active, end);
            if (access?.receiverOffset !== start) return;
            const binding = bindHlslMember(program, active.uri, sources, access, macros);
            const field = binding?.fields.find(field => field.name === last[0]);
            if (field) return typedValue(field.type, macros);
        }
        if (first[0] === '+' || first[0] === '-') return valueAt(start + 1, end, depth + 1);
    }

    function check(call: HlslConstructorCall, depth: number): HlslNumericShape | undefined {
        if (depth > 16) return;
        if (known.has(call.start)) return known.get(call.start);
        known.set(call.start, undefined);
        const shape = hlslNumericShape(call.type);
        if (!shape || call.conditional || overlaps(current!.uncertain, call.start, call.close) ||
            overlaps(macroArguments, call.start, call.end) || hlslTokens(call.type).some(token => macros.has(token[0]))) return;
        const arguments_ = call.arguments.map(argument => valueAt(argument.start, argument.end, depth + 1));
        if (!arguments_.every((argument): argument is NumericValue => Boolean(argument && !argument.rank))) return;
        const count = arguments_.reduce((sum, argument) => sum + components(argument.shape), 0);
        const expected = components(shape);
        if (count !== expected) {
            if (shape.kind !== 'scalar') issues.push({start: call.start, end: call.end,
                code: 'hlsl-constructor-components',
                message: `${call.type} needs ${expected} components but received ${count}.`});
            return;
        }
        known.set(call.start, shape);
        return shape;
    }

    function checkSwizzles() {
        const tokens = hlslTokens(clean);
        const closers = new Map<number, number>();
        const callStarts = new Map([...scan.calls, ...scan.constructors].map(call => [call.close, call.start]));
        const stack: number[] = [];
        const expected: Record<string, string> = {'(': ')', '[': ']', '{': '}'};
        for (const [index, token] of tokens.entries()) {
            if (expected[token[0]]) stack.push(index);
            else if (expected[tokens[stack.at(-1)!]?.[0]] === token[0]) closers.set(index, stack.pop()!);
        }
        function receiverStart(index: number, depth = 0): number | undefined {
            const token = tokens[index];
            if (!token || depth > 16) return;
            const previous = tokens[index - 1]?.[0];
            if (identifier.test(token[0]) && !/\w/.test(clean[token.index - 1] ?? '')) {
                if (previous === '.' || previous === '::' || previous === '->') return receiverStart(index - 2, depth + 1);
                return active.offset + token.index;
            }
            const open = closers.get(index);
            if (open === undefined) return;
            if (token[0] === ']') {
                if (open + 1 < index) return receiverStart(open - 1, depth + 1);
                return;
            }
            if (token[0] === ')') {
                const call = callStarts.get(active.offset + token.index + 1);
                if (call !== undefined) return call;
                const prior = tokens[open - 1]?.[0] ?? '';
                // A parenthesized receiver starts an expression. An unrecognized call
                // can end in parentheses too, but its argument does not give its type.
                if ((identifier.test(prior) && prior !== 'return' && prior !== 'else') || ['>', ']', ')'].includes(prior)) return;
                return active.offset + tokens[open].index;
            }
        }
        for (const [index, selector] of tokens.entries()) {
            const dot = tokens[index - 1];
            if (!identifier.test(selector[0]) || dot?.[0] !== '.' || tokens[index + 1]?.[0] === '(' || macros.has(selector[0])) continue;
            const start = active.offset + selector.index;
            const end = start + selector[0].length;
            const base = receiverStart(index - 2);
            if (base === undefined || overlaps(current!.uncertain, base, end) || overlaps(macroArguments, base, end)) continue;
            const value = valueAt(base, active.offset + dot.index, 0);
            if (!value || value.rank) continue;
            const lanes = hlslSwizzle(value.shape, selector[0]);
            const next = clean.slice(end - active.offset, (tokens[index + 4]?.index ?? clean.length) + 1);
            const write = /^\s*(?:=(?!=)|(?:[+\-*/%&|^]|<<|>>)=|\+\+|--)/.test(next);
            const reason = typeof lanes === 'string' ? lanes : write && new Set(lanes).size < lanes.length ?
                'Each destination component can only be written once.' : undefined;
            if (reason) issues.push({start, end, code: 'hlsl-invalid-swizzle', message: `Invalid swizzle '.${selector[0]}'. ${reason}`});
        }
    }

    for (const constructor of scan.constructors) check(constructor, 0);
    if (/\.\s*[A-Za-z_]/.test(clean)) checkSwizzles();
    return issues.sort((left, right) => left.start - right.start);
}
