import {hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';

type Tokens = ReturnType<typeof hlslTokens>;
type Range = readonly [number, number];
type AssignmentKind = 'initializer' | 'assignment';

export interface HlslLocalUse {
    mask: bigint;
    write?: AssignmentKind;
}

export interface HlslUnusedAssignment {
    name: string;
    start: number;
    end: number;
    kind: AssignmentKind;
    removal?: {start: number; end: number};
}

interface Node {
    next: number[];
    reads: bigint;
    write?: {mask: bigint; issue: HlslUnusedAssignment};
}

interface Loop {
    breakTo: number;
    continueTo: number;
}

function pairedTokens(tokens: Tokens) {
    const pairs = new Map<number, number>();
    const stack: {open: number; close: string}[] = [];
    for (const [index, token] of tokens.entries()) {
        const word = token[0];
        if (word === '(' || word === '[' || word === '{')
            stack.push({open: index, close: word === '(' ? ')' : word === '[' ? ']' : '}'});
        else if (word === ')' || word === ']' || word === '}') {
            const top = stack.pop();
            if (!top || top.close !== word) return;
            pairs.set(top.open, index);
        }
    }
    if (!stack.length) return pairs;
}

/** A small intraprocedural graph for statement-order reads and complete local writes. */
export function hlslUnusedAssignments(segment: Segment, tokens: Tokens, bodyOffset: number,
    locals: ReadonlyMap<number, HlslLocalUse>, literal: RegExp): HlslUnusedAssignment[] {
    const pairs = pairedTokens(tokens);
    if (!pairs) return [];
    const brackets = pairs;
    const body = tokens.findIndex(token => token.index === bodyOffset);
    const end = brackets.get(body);
    if (end === undefined) return [];
    const nodes: Node[] = [{next: [], reads: 0n}];
    const word = (index: number) => tokens[index]?.[0] ?? '';

    function node(next: number[], reads = 0n, write?: Node['write']) {
        return nodes.push({next, reads, write}) - 1;
    }

    function separator(start: number, end: number, glyph: string) {
        let index = start;
        while (index < end && word(index) !== glyph) index = (brackets.get(index) ?? index) + 1;
        return index;
    }

    function readsOf([start, end]: Range, except = -1) {
        let mask = 0n;
        for (let index = start; index < end; index++) {
            const local = locals.get(index);
            if (local && index !== except) mask |= local.mask;
        }
        return mask;
    }

    function fix(kind: AssignmentKind, first: number, name: number, end: number, canDelete: boolean) {
        if (!canDelete || word(end) !== ';') return;
        const start = tokens[first].index;
        const suffix = tokens[end].index;
        const equals = tokens[name + 1].index;
        if (!literal.test(segment.text.slice(equals + 1, suffix).trim())) return;
        if (kind === 'initializer') {
            const nameEnd = tokens[name].index + word(name).length;
            if (/^[ \t]*$/.test(segment.text.slice(nameEnd, equals)))
                return {start: segment.offset + nameEnd, end: segment.offset + suffix};
            return;
        }
        const lineStart = Math.max(segment.text.lastIndexOf('\n', start - 1), segment.text.lastIndexOf('\r', start - 1)) + 1;
        const tail = /^[ \t]*(?:\r\n|\r|\n|$)/.exec(segment.text.slice(suffix + 1));
        if (tail && /^[ \t]*$/.test(segment.text.slice(lineStart, start)) &&
            /^[ \t]*$/.test(segment.text.slice(start + word(first).length, equals))) {
            return {start: segment.offset + lineStart, end: segment.offset + suffix + 1 + tail[0].length};
        }
    }

    function expression(first: number, end: number, next: number, canDelete = false, extra = 0n) {
        const name = locals.get(first)?.write === 'assignment' ? first :
            locals.get(first + 1)?.write === 'initializer' ? first + 1 : undefined;
        if (name === undefined || name + 2 >= end || separator(first, end, ',') !== end)
            return node([next], extra | readsOf([first, end]));
        const {mask, write: kind} = locals.get(name)!;
        const start = segment.offset + tokens[name].index;
        const issue: HlslUnusedAssignment = {name: word(name), start, end: start + word(name).length, kind: kind!};
        const removal = fix(issue.kind, first, name, end, canDelete);
        if (removal) issue.removal = removal;
        return node([next], extra | readsOf([first, end], name), {mask, issue});
    }

    function sequence(start: number, end: number, next: number, loop: Loop | undefined, depth: number): number | undefined {
        const head = node([]);
        let previous = head;
        let cursor = start;
        while (cursor < end) {
            const after = node([]);
            const parsed = statement(cursor, end, after, loop, depth, true);
            if (!parsed) return;
            nodes[previous].next = [parsed.entry];
            previous = after;
            cursor = parsed.end;
        }
        nodes[previous].next = [next];
        return head;
    }

    function statement(start: number, limit: number, next: number, loop: Loop | undefined, depth: number,
        canDelete = false): {entry: number; end: number} | undefined {
        if (depth >= 64) return;
        let first = start;
        while (word(first) === '[' && brackets.has(first)) first = brackets.get(first)! + 1;
        const attributes = readsOf([start, first]);
        const head = word(first);
        if (head === '{') {
            const close = brackets.get(first);
            if (close === undefined || close >= limit) return;
            const entry = sequence(first + 1, close, next, loop, depth + 1);
            if (entry !== undefined) return {entry: attributes ? node([entry], attributes) : entry, end: close + 1};
            return;
        }
        if (head === 'if' || head === 'while' || head === 'for') {
            const close = word(first + 1) === '(' ? brackets.get(first + 1) : undefined;
            if (close === undefined || close + 1 >= limit) return;
            const open = first + 2;
            if (head === 'if') {
                const yes = statement(close + 1, limit, next, loop, depth + 1);
                if (!yes) return;
                const no = word(yes.end) === 'else' ? statement(yes.end + 1, limit, next, loop, depth + 1) :
                    {entry: next, end: yes.end};
                if (!no) return;
                return {entry: node([yes.entry, no.entry], attributes | readsOf([open, close])), end: no.end};
            }
            const condition = node([]);
            let continueTo = condition;
            let entry = condition;
            let conditionReads = readsOf([open, close]);
            let mayExit = true;
            if (head === 'for') {
                const firstSemi = separator(open, close, ';');
                const secondSemi = separator(firstSemi + 1, close, ';');
                if (secondSemi >= close) return;
                continueTo = expression(secondSemi + 1, close, condition);
                entry = expression(open, firstSemi, condition, false, attributes);
                conditionReads = readsOf([firstSemi + 1, secondSemi]);
                mayExit = firstSemi + 1 < secondSemi;
            } else if (attributes) entry = node([condition], attributes);
            const nested = statement(close + 1, limit, continueTo, {breakTo: next, continueTo}, depth + 1);
            if (!nested) return;
            nodes[condition] = {next: mayExit ? [nested.entry, next] : [nested.entry], reads: conditionReads};
            return {entry, end: nested.end};
        }
        if (head === 'do') {
            const condition = node([]);
            const nested = statement(first + 1, limit, condition, {breakTo: next, continueTo: condition}, depth + 1);
            if (!nested || word(nested.end) !== 'while' || word(nested.end + 1) !== '(') return;
            const close = brackets.get(nested.end + 1);
            if (close === undefined || close + 1 >= limit || word(close + 1) !== ';') return;
            nodes[condition] = {next: [nested.entry, next], reads: readsOf([nested.end + 2, close])};
            return {entry: attributes ? node([nested.entry], attributes) : nested.entry, end: close + 2};
        }
        const semi = separator(first, limit, ';');
        if (semi >= limit || head === 'else') return;
        if (head === 'return') return {entry: node([0], attributes | readsOf([first + 1, semi])), end: semi + 1};
        if (head === 'break' || head === 'continue') {
            if (!loop || semi !== first + 1) return;
            return {entry: node([head === 'break' ? loop.breakTo : loop.continueTo], attributes), end: semi + 1};
        }
        return {entry: expression(first, semi, next, canDelete && start === first, attributes), end: semi + 1};
    }

    const entry = sequence(body + 1, end, 0, undefined, 0);
    return entry === undefined ? [] : solve(nodes, entry);
}

function solve(nodes: Node[], entry: number) {
    const predecessors = nodes.map(() => [] as number[]);
    const reachable = new Set([entry]);
    for (const current of reachable) {
        for (const next of nodes[current].next) {
            predecessors[next].push(current);
            reachable.add(next);
        }
    }
    const live = nodes.map(() => 0n);
    const pending = new Set([...reachable].reverse());
    const out = (index: number) => nodes[index].next.reduce((mask, next) => mask | live[next], 0n);
    for (const index of pending) {
        pending.delete(index);
        const {reads, write} = nodes[index];
        const incoming = reads | (out(index) & ~(write?.mask ?? 0n));
        if (incoming !== live[index]) {
            live[index] = incoming;
            for (const predecessor of predecessors[index]) pending.add(predecessor);
        }
    }
    return [...reachable].flatMap(index => {
        const write = nodes[index].write;
        return write && !(out(index) & write.mask) ? [write.issue] : [];
    });
}
