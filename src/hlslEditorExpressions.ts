import {hlslExpressionTokens, hlslIdentifier, parseHlslExpression} from './hlslExpression';
import {hlslExpressionValue, type HlslExpressionIssue} from './hlslExpressionValue';
import {hlslMemberLookup, type HlslCallTypeResolver, type HlslMemberSource, type HlslMemberTypeResolver} from './hlslMemberBindings';
import {hlslRawTypeArgument} from './hlslResources';
import {hlslNumericShape} from './hlslNumericTypes';
import {cleanHlsl} from './hlslSignatures';
import type {Segment} from './shader';
import {scanHlslDirectives} from './hlslFunctionBindings';

const reserved = /^(?:return|case|else|if|while|switch|for|do|break|continue|discard)$/;

/** Locate the complete postfix receiver without annexing a preceding binary operator or statement. */
export function hlslExpressionMemberAccess(segment: Segment, offset: number) {
    const cursor = offset - segment.offset;
    if (cursor < 0 || cursor > segment.text.length) return;
    let start = cursor;
    let end = cursor;
    while (start > 0 && /\w/.test(segment.text[start - 1])) start--;
    while (end < segment.text.length && /\w/.test(segment.text[end])) end++;
    let dot = start;
    while (dot > 0 && /[ \t]/.test(segment.text[dot - 1])) dot--;
    if (segment.text[--dot] !== '.') return;
    const clean = cleanHlsl(segment.text, true);
    if (clean[dot] !== '.') return;
    const receiver = postfixReceiver(segment, clean, dot);
    return receiver && {...receiver, prefix: segment.text.slice(start, cursor), start: segment.offset + start, end: segment.offset + end};
}

export function activeHlslIndexSite(segment: Segment, offset: number) {
    const cursor = offset - segment.offset;
    if (cursor < 0 || cursor > segment.text.length) return;
    const clean = cleanHlsl(segment.text, true);
    const lower = Math.max(0, cursor - 2048);
    const stack: {text: string; start: number}[] = [];
    for (const token of hlslExpressionTokens(clean.slice(lower, cursor), lower)) {
        if (token.text === '(' || token.text === '[') stack.push(token);
        else if (token.text === ')' || token.text === ']') stack.pop();
        else if (token.text === ';' || token.text === '{' || token.text === '}') stack.length = 0;
    }
    const opening = stack.at(-1);
    if (opening?.text !== '[') return;
    const receiver = postfixReceiver(segment, clean, opening.start);
    return receiver && {...receiver, opening: segment.offset + opening.start};
}

function postfixReceiver(segment: Segment, clean: string, end: number) {
    const lower = Math.max(0, end - 2048);
    const tokens = hlslExpressionTokens(clean.slice(lower, end), segment.offset + lower);
    if (!tokens.length || !/^[ \t]*$/.test(segment.text.slice(tokens.at(-1)!.end - segment.offset, end))) return;
    const word = (index: number) => tokens[index]?.text ?? '';
    const openings = new Map<number, number>();
    const stack: number[] = [];
    for (const [index, token] of tokens.entries()) {
        if (token.text === '(' || token.text === '[') stack.push(index);
        else if ((token.text === ')' && word(stack.at(-1)!) === '(') ||
            (token.text === ']' && word(stack.at(-1)!) === '[')) openings.set(index, stack.pop()!);
        else if (token.text === ';' || token.text === '{' || token.text === '}') stack.length = 0;
    }

    function receiver(index: number, depth = 0): number | undefined {
        if (depth > 24 || index < 0) return;
        const name = word(index);
        const prior = word(index - 1);
        if (hlslIdentifier.test(name) && !reserved.test(name)) {
            if (prior === '->') return;
            if (prior === '.') return receiver(index - 2, depth + 1);
            if (prior === '::') return receiver(index - 2, depth + 1) ?? index - 1;
            return index;
        }
        const opening = openings.get(index);
        if (opening === undefined || opening === index - 1 && name === ']') return;
        const before = word(opening - 1);
        if (name === ']' || (hlslIdentifier.test(before) && !reserved.test(before)) || before === ']' || before === ')')
            return receiver(opening - 1, depth + 1);
        // A generic constructor needs its type spelling to be parsed with the call.
        if (before === '>' || before === '>>') {
            for (let angle = opening - 2; angle >= Math.max(0, opening - 25); angle--) {
                if (word(angle) === '<' && hlslRawTypeArgument(word, angle)?.next === opening)
                    return receiver(angle - 1, depth + 1);
            }
            let angle = opening - 2;
            while (angle >= opening - 12 && /^(?:[A-Za-z_]\w*|[1-4]|,|::)$/.test(word(angle))) angle--;
            return word(angle) === '<' ? receiver(angle - 1, depth + 1) : undefined;
        }
        return opening;
    }

    const first = receiver(tokens.length - 1);
    if (first === undefined || tokens[first].start === segment.offset + lower && lower > 0) return;
    return {receiverStart: tokens[first].start, receiverEnd: segment.offset + end};
}

export function hlslEditorExpressionReader(program: readonly Segment[], active: HlslMemberSource, sources: readonly HlslMemberSource[],
    macros: ReadonlySet<string>, resolveType?: HlslMemberTypeResolver, resolveCall?: HlslCallTypeResolver,
    report?: (issue: HlslExpressionIssue) => void) {
    const clean = cleanHlsl(active.text, true);
    const lookup = hlslMemberLookup(program, active.uri, sources, macros, resolveType, resolveCall);
    const uncertain = active.uncertain ?? scanHlslDirectives(active).ranges;
    const cache = new Map<string, ReturnType<typeof readExpression>>();
    const safeType = <T extends {type: string}>(type: T | undefined | null): T | undefined =>
        type && !(type.type.match(/[A-Za-z_]\w*/g) ?? []).some(name => macros.has(name)) ? type : undefined;

    function readExpression(start: number, end: number) {
        if (start < active.offset || end > active.offset + clean.length || end <= start || end - start > 2048 ||
            uncertain.some(span => span.start < end && start < span.end)) return;
        const tokens = hlslExpressionTokens(clean.slice(start - active.offset, end - active.offset), start);
        if (tokens.some(token => macros.has(token.text))) return;
        const node = parseHlslExpression(tokens, 0, tokens.length, (type, position) => {
            const declared = lookup.readType(active, position, type).type;
            return hlslNumericShape(declared) ? declared : undefined;
        });
        if (!node) return;
        let invalid = false;
        const evaluate = hlslExpressionValue({
            value: (name, offset) => safeType(lookup.value(name, offset)),
            call: (name, offset) => safeType(lookup.call(name, offset, false)),
            member: (type, name) => safeType(lookup.member(type, name)),
            resolveResourceTypeArgument: readTypeArgument,
            structure: lookup.structure,
            report(issue) {
                invalid = true;
                report?.(issue);
            }});
        const type = evaluate(node);
        return {type, invalid};
    }

    function read(start: number, end: number) {
        const key = `${start}/${end}`;
        if (!cache.has(key)) cache.set(key, readExpression(start, end));
        return cache.get(key);
    }

    function readTypeArgument(type: string, position: number) {
        return safeType(lookup.readType(active, position, type));
    }

    return {read, readTypeArgument, structure: lookup.structure};
}
