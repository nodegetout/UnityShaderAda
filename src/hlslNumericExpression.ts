import type {HlslExpression} from './hlslExpression';
import {hlslNumericShape, hlslSwizzle, type HlslNumericShape} from './hlslNumericTypes';

export interface NumericValue {
    type: string;
    base: string;
    shape: HlslNumericShape;
    rank: number;
    fixed: boolean;
    aliasSensitive?: true;
}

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

export function hlslNumericExpressionEvaluator(
    resolveName: (node: HlslExpression) => {type: string; rank: number} | undefined,
    aliases: ReadonlySet<string>,
    acceptsCast?: (source: HlslNumericShape, destination: HlslNumericShape) => boolean
) {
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
            const symbol = resolveName(node);
            return symbol && numeric(symbol.type, symbol.rank);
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
        if (node.kind === 'cast') {
            const target = numeric(node.text);
            if (target && (!acceptsCast || acceptsCast(left.shape, target.shape))) return target;
            return;
        }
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

    return typeOf;
}
