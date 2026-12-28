import type {HlslHalfType} from './variantEnvironment';
import {hlslMacroExpressionTokens} from './preprocessorMacros';
import {hlslExpressionTokens, parseHlslExpression, type HlslExpression} from './hlslExpression';
import {hlslExpressionValue} from './hlslExpressionValue';
import {hlslNumericExpressionEvaluator} from './hlslNumericExpression';
import {hlslNumericShape, hlslSwizzle, type HlslNumericShape} from './hlslNumericTypes';
import {withoutComments, type Segment} from './shader';
import {cleanHlsl} from './hlslSignatures';
import {hlslLocalProbe, hlslVisibleSymbolLookup} from './sourceSymbols';
import {canonicalHlslType, expandHlslType, hlslStructIdentity, isCanonicalHlslType, type HlslTypeLookup} from './hlslTypeBindings';

interface Argument {
    start: number;
    end: number;
}

const stableNumeric = /^(?:bool|int|uint|float|double)(?:[2-4](?:x[2-4])?)?$/;
const portableNumeric = /^(int|uint|float)([2-4](?:x[2-4])?)?$/;

export function hlslSignatureTypeAlternatives(type: string) {
    const match = portableNumeric.exec(type);
    return match ? ['float', 'int', 'uint'].filter(base => base !== match[1]).map(base => base + (match[2] ?? '')) : [];
}

function sameShape(left: HlslNumericShape, right: HlslNumericShape) {
    return left.kind === right.kind && left.rows === right.rows && left.columns === right.columns;
}

function canCast(source: HlslNumericShape, destination: HlslNumericShape) {
    if (source.kind === 'scalar' || sameShape(source, destination)) return true;
    if (source.kind === 'vector')
        return destination.kind === 'scalar' || destination.kind === 'vector' && destination.columns <= source.columns;
    return destination.kind === 'matrix' && destination.rows <= source.rows && destination.columns <= source.columns;
}

/** Cross-backend evidence for an exact overload match. */
export function hlslStableSignatureType(type: string, macros: ReadonlySet<string>) {
    return stableNumeric.test(type) && !macros.has(type);
}

interface TypeContext {
    file: string;
    namespace: string;
    halfType?: HlslHalfType;
    lookup: HlslTypeLookup;
    member: (type: string, name: string) => string | undefined;
    macroValues?: (start: number, end: number) => ReadonlyMap<string, string> | undefined;
    uncertain: (start: number, end: number) => boolean;
}

export function hlslSignatureArguments(segment: Segment, macros: ReadonlySet<string>, context?: TypeContext) {
    const lookup = hlslVisibleSymbolLookup([segment]);
    const probe = hlslLocalProbe(segment);
    const text = segment.text;
    const offset = segment.offset;
    const clean = cleanHlsl(text, true);
    const volatileFunctions = new Map<number, boolean>();

    function resolveType(type: string, position: number, depth = 0): string | undefined {
        if (!context || depth >= 16) return;
        const spelling = expandHlslType(type, macros, context.macroValues?.(position, position + 1));
        if (!spelling) return;
        return canonicalHlslType(spelling, macros, name => {
            const local = !name.includes('::') ? lookup(name, position)?.typeDeclaration : undefined;
            if (!local?.local) return context.lookup(name);
            if (local.end > position || context.uncertain(local.start, local.end)) return {};
            if (local.kind === 'struct') return {type: hlslStructIdentity(context.file, context.namespace, local.start)};
            return {type: local.target && resolveType(local.target, local.start, depth + 1)};
        }, context.halfType);
    }

    const stable = (type: string) => context ?
        isCanonicalHlslType(type) && (context.halfType === 'half' || !/^half\b|^half[2-4]/.test(type)) :
        hlslStableSignatureType(type, macros);

    function expression(argument: Argument, expandMacros = false) {
        const raw = text.slice(argument.start - offset, argument.end - offset);
        if (raw.length > 2048 || /\\(?:\r\n|\r|\n)/.test(raw)) return;
        const cleaned = cleanHlsl(raw, true);
        let tokens = hlslExpressionTokens(cleaned, argument.start);
        if (tokens.some(token => macros.has(token.text))) {
            if (!expandMacros || !context || context.uncertain(argument.start, argument.end)) return;
            const values = context.macroValues?.(argument.start, argument.end);
            const expanded = values && hlslMacroExpressionTokens(cleaned, argument.start, values);
            if (!expanded || expanded.some(token => macros.has(token.text))) return;
            tokens = expanded;
        }
        return parseHlslExpression(tokens, 0, tokens.length, context ? resolveType : undefined);
    }

    function numericLocal(name: string, position: number) {
        const binding = probe(name, position);
        if (!binding.declaration || !binding.function) return;
        const {start, end} = binding.function;
        if (!volatileFunctions.has(start))
            volatileFunctions.set(start, /\bvolatile\b/.test(clean.slice(start - offset, end - offset)));
        if (volatileFunctions.get(start)) return;
        const symbol = lookup(name, position);
        if (!symbol?.value || symbol.value.ambiguous || symbol.value.arrayRank < 0 ||
            !context && (symbol.detail.match(/\w+/g) ?? []).some(name => macros.has(name))) return;
        if (!context) return hlslNumericShape(symbol.detail) ? symbol : undefined;
        const {declarationStart, arrayRank, dimensions} = symbol.value;
        if (context.uncertain(declarationStart, declarationStart + symbol.name.length) || arrayRank && !dimensions) return;
        const type = resolveType(symbol.detail + (dimensions ?? ''), declarationStart);
        if (type) return {...symbol, detail: type};
    }

    function pure(node: HlslExpression, locals: boolean): boolean {
        if (node.kind === 'name') return locals && Boolean(numericLocal(node.text, node.start));
        if (node.kind === 'call') return false;
        // Numeric members and indices can only read a value that was already
        // available in this invocation. Resource loads and calls are excluded.
        return node.children.every(child => pure(child, locals));
    }

    function exact(node: HlslExpression): string | undefined {
        if (node.kind === 'group') return exact(node.children[0]);
        if (node.kind === 'cast' || node.kind === 'constructor') {
            if (context?.halfType !== 'half' && /^half(?:[2-4](?:x[2-4])?)?$/.test(node.text)) return;
            return node.text;
        }
        if (node.kind === 'name') {
            const symbol = numericLocal(node.text, node.start);
            if (symbol?.value && (context || symbol.value.arrayRank === 0)) return symbol.detail;
            return;
        }
        if (node.kind !== 'literal') return;
        if (node.text === 'true' || node.text === 'false') return 'bool';
        if (/^(?:0[xX][\da-f]+|0[bB][01]+|\d+)u$/i.test(node.text) && Number(node.text.slice(0, -1)) <= 0xffffffff) return 'uint';
        if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?f$/i.test(node.text)) return 'float';
    }

    function writable(node: HlslExpression): string | undefined {
        if (node.kind === 'group') return writable(node.children[0]);
        if (node.kind === 'name') {
            const symbol = numericLocal(node.text, node.start);
            if (symbol?.value && (context || symbol.value.arrayRank === 0) && !symbol.value.readOnly &&
                stable(symbol.detail)) return symbol.detail;
            return;
        }
        if (node.kind !== 'member') return;
        const receiver = writable(node.children[0]);
        const shape = receiver && hlslNumericShape(receiver);
        if (!receiver || !shape || shape.kind !== 'vector') return;
        const lanes = hlslSwizzle(shape, node.text);
        if (typeof lanes === 'string' || new Set(lanes).size !== lanes.length) return;
        const base = receiver.slice(0, -1);
        const type = lanes.length === 1 ? base : base + lanes.length;
        if (stable(type)) return type;
    }

    function suggest(node: HlslExpression): string | undefined {
        const known = exact(node);
        if (known) return known;
        if (node.kind === 'group' || node.kind === 'unary' && /^[-+]$/.test(node.text)) return suggest(node.children[0]);
        if (node.kind !== 'literal') return;
        if (/^\d+$/.test(node.text) && Number(node.text) <= 0x7fffffff) return 'int';
        if (/^(?:(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)$/.test(node.text)) return 'float';
    }

    function overloadType(argument: Argument, storage: string | undefined, callReturn: (offset: number) => string | undefined) {
        const node = expression(argument, true);
        if (!node) return;
        const simple = exact(node) ?? storage ?? suggest(node);
        if (simple && stable(simple)) return simple;
        if (!context || context.uncertain(argument.start, argument.end)) return;
        const evaluate = hlslExpressionValue({
            value(name, position) {
                const type = numericLocal(name, position)?.detail;
                return type ? {type} : undefined;
            },
            call(_name, position) {
                const type = callReturn(position);
                return type ? {type} : undefined;
            },
            member(receiver, name) {
                const type = context.member(receiver.type, name);
                return type ? {type} : undefined;
            },
            literal: suggest
        });
        const type = evaluate(node)?.type;
        if (type && stable(type)) return type;
    }

    return {
        overloadType,
        pure(argument: Argument) {
            const node = expression(argument);
            return Boolean(node && pure(node, true));
        },
        constant(argument: Argument) {
            const node = expression(argument);
            return Boolean(node && pure(node, false));
        },
        exact(argument: Argument) {
            const node = expression(argument);
            const type = node && exact(node);
            if (type && stable(type)) return type;
        },
        writableType(argument: Argument) {
            const node = expression(argument, true);
            return node && writable(node);
        },
        vectorTemporary(argument: Argument) {
            let node = expression(argument, true);
            while (node?.kind === 'group') node = node.children[0];
            return node?.kind === 'constructor' && hlslNumericShape(node.text)?.kind === 'vector';
        },
        macroArgument(argument: Argument) {
            const raw = clean.slice(argument.start - offset, argument.end - offset);
            return (raw.match(/[A-Za-z_]\w*/g) ?? []).some(name => macros.has(name));
        },
        suggestedParameter(argument: Argument) {
            const node = expression(argument);
            const type = node && suggest(node);
            if (!node || !type || !hlslStableSignatureType(type, macros)) return;
            return {type, name: node.kind === 'name' ? node.text : undefined, constant: pure(node, false)};
        },
        configuredValue(raw: string, position: number, type: string, allowLocalReads = true) {
            const value = raw.trim();
            const destination = hlslNumericShape(type);
            if (!destination || macros.has(type) || !value || value.length > 2048 ||
                /[\r\n#\\]/.test(value) || withoutComments(value) !== value) return;
            const tokens = hlslExpressionTokens(value, 0);
            if (tokens.some(token => macros.has(token.text))) return;
            const node = parseHlslExpression(tokens, 0, tokens.length);
            if (!node) return;
            const evaluate = hlslNumericExpressionEvaluator(reference => {
                if (!allowLocalReads) return;
                const symbol = numericLocal(reference.text, position);
                return symbol?.value && {type: symbol.detail, rank: symbol.value.arrayRank};
            }, new Set(), canCast);
            const produced = evaluate(node);
            if (!produced || produced.rank || !sameShape(produced.shape, destination)) return;
            return produced.fixed && produced.type === type ? value : `(${type})(${value})`;
        }
    };
}
