import {hlslExpressionTokens, hlslExpressionTypeToken, hlslIdentifier, parseHlslExpression, type HlslExpression} from './hlslExpression';
import {hlslNumericShape, type HlslNumericShape} from './hlslNumericTypes';

interface Span {start: number; end: number}

export interface ExpressionShapeIssue extends Span {
    code: 'hlsl-assignment-shape' | 'hlsl-arithmetic-shape' | 'hlsl-condition-shape';
    message: string;
}

const delimiters = new Map([['(', ')'], ['[', ']'], ['{', '}']]);
const control = /^(?:if|while|for|switch)$/;
const comparison = /^(?:==|!=|<=|>=|<|>)$/;
const scalar = (shape: HlslNumericShape) => shape.rows === 1 && shape.columns === 1;
const contains = (outer: HlslNumericShape, inner: HlslNumericShape) => outer.rows >= inner.rows && outer.columns >= inner.columns;
const shapeLabel = (shape: HlslNumericShape) => scalar(shape) ? 'a scalar' : shape.kind === 'matrix'
    ? `a ${shape.rows} × ${shape.columns} matrix` : `a ${shape.columns}-component vector`;

export function hlslExpressionShapeIssues(clean: string, offset: number, functionBodies: readonly number[],
    shapeAt: (start: number, end: number) => HlslNumericShape | undefined, opaque: (span: Span) => boolean): ExpressionShapeIssue[] {
    const tokens = hlslExpressionTokens(clean, offset);
    const word = (index: number) => tokens[index]?.text ?? '';
    const closing = new Map<number, number>();
    const stack: number[] = [];
    const indices = new Map<number, number>();
    for (const [index, token] of tokens.entries()) {
        indices.set(token.start, index);
        if (delimiters.has(token.text)) stack.push(index);
        else if (token.text === delimiters.get(word(stack.at(-1)!))) closing.set(stack.pop()!, index);
    }
    if (stack.length) return [];
    const issues: ExpressionShapeIssue[] = [];

    function expressionShape(node: HlslExpression): HlslNumericShape | undefined {
        if (node.kind === 'group') return expressionShape(node.children[0]);
        if (node.kind !== 'binary' || !(node.text === '+' || comparison.test(node.text))) {
            for (const child of node.children) expressionShape(child);
            return shapeAt(node.start, node.end);
        }
        const [left, right] = node.children.map(expressionShape);
        if (!left || !right) return;
        if (scalar(left)) return right;
        if (scalar(right)) return left;
        if (left.kind === right.kind) {
            if (contains(left, right)) return right;
            if (contains(right, left)) return left;
            if (node.text === '+' && left.kind === 'matrix') {
                const between = clean.slice(node.children[0].end - offset, node.children[1].start - offset);
                const start = node.children[0].end + between.indexOf('+');
                issues.push({start, end: start + 1, code: 'hlsl-arithmetic-shape',
                    message: `Cannot add ${shapeLabel(left)} to ${shapeLabel(right)}.`});
            }
        }
    }

    function expression(first: number, end: number) {
        const node = parseHlslExpression(tokens, first, end);
        return node && !opaque(node) ? node : undefined;
    }

    function condition(first: number, end: number) {
        const node = expression(first, end);
        const shape = node && expressionShape(node);
        if (node && shape && !scalar(shape)) issues.push({start: node.start, end: node.end, code: 'hlsl-condition-shape',
            message: `This condition requires a scalar, but the expression has ${shapeLabel(shape)}.`});
    }

    function statement(first: number, end: number) {
        if (word(first) === 'return') first++;
        let assign = first;
        while (assign < end && word(assign) !== '=') assign = (closing.get(assign) ?? assign) + 1;
        const rhs = expression(assign < end ? assign + 1 : first, end);
        if (!rhs) return;
        const from = expressionShape(rhs);
        if (assign >= end) return;
        let typeStart = first;
        while (/^(?:const|static|precise|volatile)$/.test(word(typeStart))) typeStart++;
        const type = hlslExpressionTypeToken(tokens, typeStart);
        const declaration = type?.next === assign - 1 && hlslIdentifier.test(word(assign - 1));
        const lhs = declaration ? undefined : expression(first, assign);
        const lhsShape = lhs && expressionShape(lhs);
        if (!from || from.kind !== 'vector') return;
        const to = declaration && !opaque({start: tokens[typeStart].start, end: tokens[assign - 1].end})
            ? hlslNumericShape(type.type) : lhsShape;
        if (to?.kind === 'vector' && to.columns > from.columns && !scalar(from)) {
            issues.push({start: rhs.start, end: rhs.end, code: 'hlsl-assignment-shape',
                message: `Cannot implicitly convert ${shapeLabel(from)} to ${shapeLabel(to)}.`});
        }
    }

    for (const body of functionBodies) {
        const open = indices.get(body);
        const end = open === undefined ? undefined : closing.get(open);
        if (open === undefined || end === undefined) continue;
        for (let cursor = open + 1; cursor < end;) {
            const head = word(cursor);
            const controlEnd = control.test(head) && word(cursor + 1) === '(' ? closing.get(cursor + 1) : undefined;
            if (controlEnd !== undefined) {
                if (head === 'if' || head === 'while') condition(cursor + 2, controlEnd);
                cursor = controlEnd + 1;
                continue;
            }
            if (['{', '}', ';', 'else', 'do'].includes(head)) {
                cursor++;
                continue;
            }
            if (head === '[' && closing.has(cursor)) {
                cursor = closing.get(cursor)! + 1;
                continue;
            }
            let stop = cursor;
            const label = head === 'case' || head === 'default';
            while (stop < end && ![';', '}', '{'].includes(word(stop)) && !(label && word(stop) === ':'))
                stop = (closing.get(stop) ?? stop) + 1;
            if (word(stop) === ';') statement(cursor, stop);
            cursor = (word(stop) === '{' ? closing.get(stop) ?? stop : stop) + 1;
        }
    }
    return issues;
}
