import type {HlslExpression} from './hlslExpression';
import type {HlslMemberType} from './hlslMemberBindings';
import {hlslNumericShape, hlslSwizzle, type HlslNumericShape} from './hlslNumericTypes';
import {hlslResourceArgumentMismatch, hlslResourceMethod, hlslResourceType, hlslStructuredBuffer} from './hlslResources';

export interface HlslExpressionIssue {
    start: number;
    end: number;
    code: 'hlsl-arithmetic-shape' | 'hlsl-condition-shape' | 'hlsl-invalid-index' | 'hlsl-invalid-swizzle' |
        'hlsl-resource-arguments' | 'hlsl-unknown-member';
    message: string;
}

interface Environment {
    value: (name: string, offset: number) => HlslMemberType | undefined;
    call: (name: string, offset: number) => HlslMemberType | null | undefined;
    member: (type: HlslMemberType, name: string) => HlslMemberType | undefined;
    literal?: (node: HlslExpression) => string | undefined;
    structure?: (type: HlslMemberType) => {type: string; complete: boolean} | undefined;
    report?: (issue: HlslExpressionIssue) => void;
}

const arraySuffix = /(?:\[[^\[\]]*\])+$/;
const arithmetic = /^[+*/%-]$/;
const comparison = /^(?:==|!=|<=|>=|<|>)$/;
const size = (shape: HlslNumericShape) => shape.kind === 'matrix' ? `${shape.rows}x${shape.columns}` :
    shape.kind === 'vector' ? String(shape.columns) : '';
const contains = (outer: HlslNumericShape, inner: HlslNumericShape) => outer.rows >= inner.rows && outer.columns >= inner.columns;
const sameShape = (left: HlslNumericShape, right: HlslNumericShape) =>
    left.kind === right.kind && left.rows === right.rows && left.columns === right.columns;
const label = (shape: HlslNumericShape) => shape.kind === 'matrix' ? `a ${shape.rows} × ${shape.columns} matrix` :
    shape.kind === 'vector' ? `a ${shape.columns}-component vector` : 'a scalar';

function baseType(type: string) {
    return /<([A-Za-z_]\w*)/.exec(type)?.[1] ?? (/^(?:vector|matrix)$/.test(type) ? 'float' : type.replace(/[1-4](?:x[1-4])?$/, ''));
}

function arithmeticType(left: string, right: string) {
    const a = baseType(left);
    const b = baseType(right);
    // Width is independent of precision, but the resulting scalar type is not
    // predictable when platform-dependent precision types are mixed.
    if (a === b) return a;
    if (!/^(?:bool|int|uint|float|double)$/.test(a) || !/^(?:bool|int|uint|float|double)$/.test(b)) return;
    return ['double', 'float', 'uint', 'int', 'bool'].find(type => a === type || b === type);
}

function literalType(text: string) {
    if (text === 'true' || text === 'false') return 'bool';
    if (/^(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+)[uU]$/.test(text)) return 'uint';
    if (/^(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+)$/.test(text)) return 'int';
    if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fF]?$/.test(text)) return 'float';
}

function literalIndex(node: HlslExpression): number | undefined {
    if (node.kind === 'group') return literalIndex(node.children[0]);
    if (node.kind === 'unary' && /^[-+]$/.test(node.text)) {
        const value = literalIndex(node.children[0]);
        return value === undefined ? undefined : node.text === '-' ? -value : value;
    }
    if (node.kind !== 'literal' || !literalType(node.text) || /^(?:true|false)$/.test(node.text)) return;
    const number = Number(/^0[xX]/.test(node.text) ? node.text.replace(/[uU]$/, '') : node.text.replace(/[fFuU]$/, ''));
    if (Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER) return number;
}

function isLiteral(node: HlslExpression): boolean {
    return node.kind === 'literal' || node.kind === 'group' && isLiteral(node.children[0]);
}

function commonShape(left: HlslNumericShape, right: HlslNumericShape) {
    if (left.kind === 'scalar') return right;
    if (right.kind === 'scalar') return left;
    if (left.kind === right.kind) {
        if (contains(left, right)) return right;
        if (contains(right, left)) return left;
    }
}

/** Editing follows verified Unity conversions. Refactor inference keeps its stricter fixed-type rules. */
export function hlslExpressionValue(environment: Environment) {
    const cache = new Map<HlslExpression, HlslMemberType | undefined>();
    const result = (base: string, shape: HlslNumericShape) => ({type: base + size(shape)});

    function report(span: {start: number; end: number}, code: HlslExpressionIssue['code'], message: string) {
        environment.report?.({start: span.start, end: span.end, code, message});
    }

    function evaluate(node: HlslExpression): HlslMemberType | undefined {
        if (cache.has(node)) return cache.get(node);
        const inferred = infer(node);
        cache.set(node, inferred);
        return inferred;
    }

    function infer(node: HlslExpression): HlslMemberType | undefined {
        if (node.kind === 'name') return environment.value(node.text, node.start);
        if (node.kind === 'literal') {
            const type = environment.literal ? environment.literal(node) : literalType(node.text);
            return type ? {type} : undefined;
        }
        if (node.kind === 'call') {
            const [callee, ...args] = node.children;
            const types = args.map(evaluate);
            if (callee.kind === 'name') return environment.call(callee.text, callee.nameStart ?? callee.start) ?? undefined;
            if (callee.kind !== 'member') return;
            const receiver = evaluate(callee.children[0]);
            const method = receiver && hlslResourceMethod(receiver, callee.text);
            if (!method) return;
            if (args.length < method.required || args.length > method.parameters.length) {
                report(node, 'hlsl-resource-arguments',
                    `${method.kind}.${callee.text} requires ${method.required}–${method.parameters.length} arguments.`);
                return;
            }
            for (const [index, arg] of args.entries()) {
                const problem = hlslResourceArgumentMismatch(method.parameters[index], types[index], isLiteral(arg));
                if (problem) {
                    report(arg, 'hlsl-resource-arguments', problem);
                    return;
                }
            }
            return method.element;
        }
        const [left, right, last] = node.children.map(evaluate);
        if (node.kind === 'group') return left;
        if (node.kind === 'cast')
            return hlslNumericShape(node.text) && node.children.every(child => cache.get(child)) ? {type: node.text} : undefined;
        if (node.kind === 'constructor') {
            const shape = hlslNumericShape(node.text);
            const arguments_ = node.children.map(child => hlslNumericShape(cache.get(child)?.type ?? ''));
            if (shape && arguments_.every(argument => argument !== undefined) &&
                arguments_.reduce((count, argument) => count + argument.rows * argument.columns, 0) === shape.rows * shape.columns)
                return {type: node.text};
            return;
        }
        if (!left) return;
        const leftShape = hlslNumericShape(left.type);
        if (node.kind === 'index') {
            if (!right) return;
            const selector = node.children[1];
            const extent = arraySuffix.exec(left.type);
            const indexShape = hlslNumericShape(right.type);
            const buffer = !extent && hlslStructuredBuffer(left.type);
            if (buffer) {
                if (indexShape?.kind === 'scalar') return {...left.resourceElement ?? {type: buffer.element}, bufferElement: true};
                if (indexShape || right.declaration || arraySuffix.test(right.type) || hlslResourceType(right.type))
                    report(selector, 'hlsl-invalid-index', 'A structured buffer index must be a scalar expression.');
                return;
            }
            if (!extent && !leftShape) return;
            if (!indexShape && !arraySuffix.test(right.type)) return;
            if (indexShape?.kind !== 'scalar' || !extent && leftShape?.kind === 'scalar') {
                report(selector, 'hlsl-invalid-index', !extent && leftShape?.kind === 'scalar' ?
                    'A scalar value cannot be indexed.' : 'An index must be a scalar expression.');
                return;
            }
            const outer = extent && /^\[(\d*)[^\]]*\]/.exec(extent[0]);
            const explicit = outer && /^\[\d+\]$/.test(outer[0]) ? Number(outer[1]) : undefined;
            const bound = extent ? explicit : leftShape?.kind === 'matrix' ? leftShape.rows : leftShape?.columns;
            const literal = literalIndex(selector);
            const index = literal === undefined ? undefined : Math.trunc(literal);
            if (index !== undefined && bound !== undefined && (index < 0 || index >= bound)) {
                report(selector, 'hlsl-invalid-index', `Index ${index} is outside the range 0–${bound - 1}.`);
                return;
            }
            if (extent && outer) return {...left, type: left.type.slice(0, extent.index) + extent[0].slice(outer[0].length)};
            const base = baseType(left.type);
            return {type: leftShape?.kind === 'matrix' ? base + leftShape.columns : base};
        }
        if (node.kind === 'member') {
            if (!leftShape) {
                const member = environment.member(left, node.text);
                if (member) return left.bufferElement ? {...member, bufferElement: true} : member;
                const structure = left.bufferElement && environment.structure?.(left);
                if (structure && structure.complete && node.operator)
                    report(node.operator, 'hlsl-unknown-member', `${structure.type} has no member '${node.text}'.`);
                return;
            }
            const lanes = hlslSwizzle(leftShape, node.text);
            if (typeof lanes === 'string') {
                if (node.operator) report(node.operator, 'hlsl-invalid-swizzle', `Invalid swizzle '.${node.text}'. ${lanes}`);
                return;
            }
            return {type: baseType(left.type) + (lanes.length === 1 ? '' : lanes.length)};
        }
        if (!leftShape) return;
        if (node.kind === 'unary') {
            if (node.text === '!') return result('bool', leftShape);
            if (/^[-+~]$/.test(node.text)) return left;
            return;
        }
        const rightShape = right && hlslNumericShape(right.type);
        if (!right || !rightShape) return;
        if (node.kind === 'conditional') {
            const lastShape = last && hlslNumericShape(last.type);
            if (!last || !lastShape) return;
            const branchShape = commonShape(rightShape, lastShape);
            if (!branchShape) return;
            if (leftShape.kind !== 'scalar' &&
                [rightShape, lastShape].some(branch => branch.kind !== 'scalar' && !sameShape(leftShape, branch))) {
                report(node.children[0], 'hlsl-condition-shape',
                    `The conditional expression has ${label(leftShape)}, which does not match the branch values.`);
                return;
            }
            const type = arithmeticType(right.type, last.type);
            return type ? result(type, branchShape.kind === 'scalar' && leftShape.kind !== 'scalar' ? leftShape : branchShape) : undefined;
        }
        if (node.kind !== 'binary' || !(arithmetic.test(node.text) || comparison.test(node.text) || /^(?:&&|\|\|)$/.test(node.text))) return;
        const shape = commonShape(leftShape, rightShape);
        if (!shape) {
            if (node.text === '+' && leftShape.kind === 'matrix' && rightShape.kind === 'matrix' && node.operator)
                report(node.operator, 'hlsl-arithmetic-shape', `Cannot add ${label(leftShape)} to ${label(rightShape)}.`);
            return;
        }
        if (!arithmetic.test(node.text)) return result('bool', shape);
        const type = arithmeticType(left.type, right.type);
        return type ? result(type, shape) : undefined;
    }

    return evaluate;
}
