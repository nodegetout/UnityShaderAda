import {hlslCallArityMatches, scanHlslDirectives, scanHlslFunctionBindings, type HlslConstructorCall} from './hlslFunctionBindings';
import {bindHlslMember, type HlslCallTypeResolver, type HlslMemberSource, type HlslMemberTypeResolver} from './hlslMemberBindings';
import {hlslMemberAccess, hlslMethodAt, hlslStructs, type HlslStructMethod} from './hlslMembers';
import {hlslNumericLiteral, hlslNumericShape, hlslSwizzle, type HlslNumericShape} from './hlslNumericTypes';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';
import {hlslVisibleSymbolLookup, visibleSourceSymbols, type SourceSymbol} from './sourceSymbols';
import {hlslExpressionShapeIssues, type ExpressionShapeIssue} from './hlslExpressionShapeDiagnostics';
import {hlslEditorExpressionReader} from './hlslEditorExpressions';
import type {HlslExpressionIssue} from './hlslExpressionValue';

interface Span { start: number; end: number }
interface NumericValue { shape: HlslNumericShape; rank: number }

const scalar: HlslNumericShape = {kind: 'scalar', rows: 1, columns: 1};
const components = (shape: HlslNumericShape) => shape.rows * shape.columns;
const identifier = /^[A-Za-z_]\w*$/;

function vector(length: number): HlslNumericShape {
    return length === 1 ? scalar : {kind: 'vector', rows: 1, columns: length};
}

function typedValue(type: string, macros: ReadonlySet<string>, rank?: number): NumericValue | undefined {
    if (rank !== undefined && rank < 0) return;
    const firstBracket = type.indexOf('[');
    const base = firstBracket < 0 ? type : type.slice(0, firstBracket);
    if (hlslTokens(base).some(token => macros.has(token[0]))) return;
    const shape = hlslNumericShape(base);
    if (!shape) return;
    rank ??= 0;
    let depth = 0;
    if (firstBracket >= 0) for (const character of type.slice(firstBracket)) {
        if (character === '[' && depth++ === 0) rank++;
        else if (character === ']') depth--;
    }
    if (rank >= 0) return {shape, rank};
}

interface ComponentIssue extends Span {
    code: 'hlsl-constructor-components' | 'hlsl-invalid-swizzle' | 'hlsl-unknown-member';
    message: string;
}

type NumericIssue = ComponentIssue | ExpressionShapeIssue | HlslExpressionIssue;

export function hlslNumericIssues(program: readonly Segment[], active: HlslMemberSource,
    sources: readonly HlslMemberSource[], inheritedMacros: ReadonlySet<string> = new Set(),
    resolveType?: HlslMemberTypeResolver, resolveCall?: HlslCallTypeResolver): NumericIssue[] {
    const scan = scanHlslFunctionBindings(active);
    if (!scan.balanced) return [];
    const clean = cleanHlsl(active.text, true);
    const hasSwizzles = /\.\s*[A-Za-z_]/.test(clean);
    const functionBodies = scan.declarations.flatMap(item => item.definition ? [item.definition.body] : []);
    if (!scan.constructors.length && !hasSwizzles && !functionBodies.length) return [];
    const groups = sources.map(source => ({source, parsed: source === active ? scan : scanHlslFunctionBindings(source),
        uncertain: source.uncertain ?? scanHlslDirectives(source).ranges}));
    if (groups.some(({source, parsed}) => parsed.includes.some(include => !include.specifier || include.conditional) ||
        /\\(?:\r\n|\r|\n)/.test(cleanHlsl(source.text)))) return [];
    const current = groups.find(group => group.source === active);
    if (!current) return [];
    const macros = new Set([...inheritedMacros, ...groups.flatMap(group => group.parsed.macroNames)]);
    const macroArguments = [...scan.calls, ...scan.constructors].filter(call => macros.has(call.name)).flatMap(call => call.arguments);
    const constructed = new Map(scan.constructors.map(call => [call.start, call]));
    const calls = new Map(scan.calls.map(call => [call.calleeStart ?? call.start, call]));
    const known = new Map<number, HlslNumericShape | undefined>();
    const issues: NumericIssue[] = [];
    const editor = hlslEditorExpressionReader(program, active, sources, macros, resolveType, resolveCall, issue => issues.push(issue));
    const visibleSymbol = hlslVisibleSymbolLookup(program);
    const structs = active.structs ?? hlslStructs(active);
    const methodSymbols = new Map<HlslStructMethod, ReturnType<typeof hlslVisibleSymbolLookup>>();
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

    function resolvedValue(type: string, source: HlslMemberSource, position: number, rank?: number) {
        return typedValue(resolveType?.(source, position, type)?.type ?? type, macros, rank);
    }

    function declaredValue(symbol: SourceSymbol, source: HlslMemberSource, uncertain: readonly Span[]) {
        const declaration = symbol.value;
        if (declaration && !declaration.ambiguous &&
            !overlaps(uncertain, declaration.declarationStart, declaration.declarationStart + symbol.name.length))
            return resolvedValue(symbol.detail, source, declaration.declarationStart, declaration.arrayRank);
    }

    function symbolAt(name: string, offset: number) {
        const method = hlslMethodAt(active, offset, structs);
        if (method) {
            let lookup = methodSymbols.get(method.method);
            if (!lookup) {
                lookup = hlslVisibleSymbolLookup([method.segment]);
                methodSymbols.set(method.method, lookup);
            }
            const local = lookup(name, offset);
            if (local) return declaredValue(local, active, current!.uncertain);
            if (!method.method.static) {
                const fields = method.owner.fields.filter(field => field.name === name);
                if (fields.length) {
                    const [field] = fields;
                    if (fields.length === 1 && !overlaps(current!.uncertain, field.start, field.end))
                        return resolvedValue(field.type, active, field.start);
                    return;
                }
            }
            if (method.owner.unparsedMembers) return;
        } else if (structs.some(struct => struct.start <= offset && offset < struct.end)) return;
        const local = visibleSymbol(name, offset);
        const matches = local ? groups.filter(({source}) => source.uri === active.uri && source.offset === local.value?.segmentOffset)
            .map(({source, uncertain}) => ({symbol: local, source, uncertain})) : groups.filter(({source}) => source.uri !== active.uri && source.text.includes(name))
            .flatMap(({source, uncertain}) => {
                const symbol = exportedSymbol(source, name);
                return symbol ? [{symbol, source, uncertain}] : [];
            });
        if (matches.length !== 1) return;
        const {symbol, source, uncertain} = matches[0];
        return declaredValue(symbol, source, uncertain);
    }

    function functionShape(start: number, end: number) {
        const call = calls.get(start);
        if (!call || call.close !== end || call.conditional) return;
        const resolved = resolveCall?.(call.start);
        if (resolved !== undefined) return resolved && typedValue(resolved.type, macros) || undefined;
        if (call.qualified) return;
        const method = hlslMethodAt(active, start, structs);
        if (method?.owner.unparsedMembers || method?.owner.methods?.some(candidate => candidate.name === call.name)) return;
        const named = groups.filter(({source}) => source.text.includes(call.name));
        if (named.some(({parsed}) => !parsed.balanced || parsed.uncertainNames.includes(call.name))) return;
        const candidates = named.flatMap(({source, parsed, uncertain}) => parsed.declarations
            .filter(declaration => declaration.name === call.name && hlslCallArityMatches(declaration, call.arguments.length))
            .map(declaration => ({source, declaration, uncertain})));
        const returned = candidates.map(({source, declaration, uncertain}) => declaration.returnType &&
            !declaration.qualified && !declaration.conditional && !overlaps(uncertain, declaration.start, declaration.end) ?
            resolvedValue(declaration.returnType, source, declaration.returnTypeRange?.start ?? declaration.start) : undefined);
        const value = returned[0];
        if (value && returned.every(type => type?.rank === value.rank && type.shape.kind === value.shape.kind &&
            type.shape.rows === value.shape.rows && type.shape.columns === value.shape.columns)) return value;
    }

    function valueAt(from: number, to: number, depth: number): NumericValue | undefined {
        if (depth > 16 || to - from > 2048) return;
        const part = clean.slice(from - active.offset, to - active.offset);
        const text = part.trim();
        const start = from + part.indexOf(text);
        const end = start + text.length;
        const tokens = hlslTokens(text);
        if (!tokens.length || tokens.length > 256 || tokens.some(token => macros.has(token[0]))) return;
        if (!overlaps(current!.uncertain, start, end) && !overlaps(macroArguments, start, end)) {
            const inferred = editor.read(start, end);
            if (inferred?.invalid) return;
            if (inferred?.type) {
                const value = typedValue(inferred.type.type, macros);
                if (value) return value;
            }
        }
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
                const cast = resolvedValue(text.slice(1, close.index).replace(/\s/g, ''), active, start);
                if (cast && !cast.rank && valueAt(start + close.index + 1, end, depth + 1)) return cast;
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
            if (!access || (access.receiverStart ?? access.receiverOffset) !== start) return;
            const binding = bindHlslMember(program, active.uri, sources, access, macros, false, resolveType, resolveCall);
            const field = binding?.fields.find(field => field.name === last[0]);
            const owner = field && sources.find(source => source.uri === binding?.uri &&
                source.offset <= field.start && field.start < source.offset + source.text.length);
            if (owner && field) return resolvedValue(field.type, owner, field.start);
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
        const openers = new Map<number, number>();
        const callStarts = new Map([...scan.constructors.map(call => [call.close, call.start] as const),
            ...scan.calls.map(call => [call.close, call.calleeStart ?? call.start] as const)]);
        const stack: number[] = [];
        const expected: Record<string, string> = {'(': ')', '[': ']', '{': '}'};
        for (const [index, token] of tokens.entries()) {
            if (expected[token[0]]) stack.push(index);
            else if (expected[tokens[stack.at(-1)!]?.[0]] === token[0]) {
                const open = stack.pop()!;
                closers.set(index, open);
                openers.set(open, index);
            }
        }
        function grouping(open: number) {
            const prior = tokens[open - 1]?.[0] ?? '';
            // An unrecognized call can end in parentheses too. Its argument
            // does not give the type of the expression or count as a write.
            return !(identifier.test(prior) && prior !== 'return' && prior !== 'else') && !['>', ']', ')'].includes(prior);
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
                if (grouping(open)) return active.offset + tokens[open].index;
            }
        }
        function writtenThrough(index: number, base: number) {
            let next = index + 1;
            let start = base - active.offset;
            // A write through a later selector or an index requires its receiver
            // to be writable too. Follow only postfix operations and grouping.
            for (let depth = 0; depth < 16; depth++) {
                const token = tokens[next];
                if (token?.[0] === '.' && identifier.test(tokens[next + 1]?.[0] ?? '') &&
                    !macros.has(tokens[next + 1][0])) next += 2;
                else if (token?.[0] === '[' && openers.has(next)) next = openers.get(next)! + 1;
                else if (token?.[0] === ')') {
                    const open = closers.get(next);
                    if (open === undefined || !grouping(open) || tokens[open + 1].index !== start) break;
                    start = tokens[open].index;
                    next++;
                } else break;
            }
            const suffix = tokens[next] ? clean.slice(tokens[next].index, tokens[next].index + 3) : '';
            if (/^(?:=(?!=)|(?:[+\-*/%&|^]|<<|>>)=|\+\+|--)/.test(suffix)) return true;
            if (suffix.startsWith('(')) return false;
            while (start > 0 && /\s/.test(clean[start - 1])) start--;
            const prefix = clean.slice(Math.max(0, start - 2), start);
            return (prefix === '++' || prefix === '--') && clean[start - 3] !== prefix[0];
        }
        for (const [index, selector] of tokens.entries()) {
            const dot = tokens[index - 1];
            if (!identifier.test(selector[0]) || dot?.[0] !== '.' || tokens[index + 1]?.[0] === '(' || macros.has(selector[0])) continue;
            const start = active.offset + selector.index;
            const end = start + selector[0].length;
            const base = receiverStart(index - 2);
            if (base === undefined || overlaps(current!.uncertain, base, end) || overlaps(macroArguments, base, end)) continue;
            const value = valueAt(base, active.offset + dot.index, 0);
            if (!value) {
                if (!resolveType && !resolveCall) continue;
                const access = hlslMemberAccess(active, end);
                const binding = access && (access.receiverStart ?? access.receiverOffset) === base ?
                    bindHlslMember(program, active.uri, sources, access, macros, false, resolveType, resolveCall) : undefined;
                if (binding?.complete && !binding.fields.some(field => field.name === selector[0]))
                    issues.push({start, end, code: 'hlsl-unknown-member', message: `Type '${binding.type}' has no field '${selector[0]}'.`});
                continue;
            }
            if (value.rank) continue;
            const lanes = hlslSwizzle(value.shape, selector[0]);
            const reason = typeof lanes === 'string' ? lanes : new Set(lanes).size < lanes.length && writtenThrough(index, base) ?
                'A swizzle with repeated components cannot be used as a write target.' : undefined;
            if (reason) issues.push({start, end, code: 'hlsl-invalid-swizzle', message: `Invalid swizzle '.${selector[0]}'. ${reason}`});
        }
    }

    for (const constructor of scan.constructors) check(constructor, 0);
    if (hasSwizzles) checkSwizzles();
    if (functionBodies.length) issues.push(...hlslExpressionShapeIssues(clean, active.offset, functionBodies, (start, end) => {
        const value = valueAt(start, end, 0);
        return value && !value.rank ? value.shape : undefined;
    }, ({start, end}) => overlaps(current.uncertain, start, end) || overlaps(macroArguments, start, end) ||
        macros.size > 0 && hlslTokens(clean.slice(start - active.offset, end - active.offset)).some(token => macros.has(token[0]))));
    return [...new Map(issues.map(issue => [`${issue.code}/${issue.start}/${issue.end}`, issue])).values()]
        .sort((left, right) => left.start - right.start);
}
