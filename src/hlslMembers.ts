import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';

export interface HlslMemberAccess {
    receiver: string;
    receiverOffset: number;
    receiverIndices?: number;
    parents?: {name: string; indices: number}[];
    prefix: string;
    start: number;
    end: number;
}

interface HlslStructField {
    name: string;
    type: string;
    start: number;
    end: number;
}

interface HlslStruct {
    fields: HlslStructField[];
}

type Tokens = ReturnType<typeof hlslTokens>;
const identifier = /^[A-Za-z_]\w*$/;
const modifier = /^(?:const|static|uniform|volatile|extern|precise|groupshared|shared|in|out|inout|linear|centroid|nointerpolation|noperspective|sample|row_major|column_major|snorm|unorm)$/;
const reserved = /^(?:if|else|for|while|do|switch|case|default|break|continue|return|discard|struct|cbuffer|tbuffer|typedef|namespace|register|packoffset|true|false|void)$/;
const horizontalSpace = /^[ \t]*$/;

const maxPathParts = 8;
const maxIndices = 4;
const maxIndexTokens = 128;
const maxIndexLength = 512;
const incompleteIndexTail = /^[+*/%<>=!&|^~?:.,-]$/;

function indexOpener(source: string, clean: string, tokens: Tokens, close: number): number | undefined {
    const end = tokens[close].index + 1;
    const expected = ['['];
    const last = tokens[close - 1];
    if (!last || (incompleteIndexTail.test(last[0]) &&
        !((last[0] === '+' || last[0] === '-') && tokens[close - 2]?.[0] === last[0] &&
            tokens[close - 2].index + 1 === last.index))) return;
    for (let index = close - 1; index >= 0 && close - index <= maxIndexTokens; index--) {
        const match = tokens[index];
        if (end - match.index > maxIndexLength) return;
        const token = match[0];
        if (token === ']') expected.push('[');
        else if (token === ')') expected.push('(');
        else if (token === '[' || token === '(') {
            if (expected.pop() !== token || (token === '[' && /^[,\]]$/.test(tokens[index + 1]?.[0] ?? ''))) return;
            if (!expected.length) {
                if (source.slice(match.index, end) === clean.slice(match.index, end)) return index;
                return;
            }
        } else if (/^[{};#]$/.test(token)) return;
    }
}

function receiverPath(source: string, clean: string, tokens: Tokens, dot: number) {
    const parts: {name: string; offset: number; indices: number}[] = [];
    let index = dot - 1;
    let nextOffset = tokens[dot].index;
    while (index >= 0 && parts.length < maxPathParts) {
        let count = 0;
        while (tokens[index]?.[0] === ']') {
            const end = tokens[index].index + 1;
            if (count >= maxIndices || !horizontalSpace.test(source.slice(end, nextOffset))) return;
            const open = indexOpener(source, clean, tokens, index);
            if (open === undefined) return;
            nextOffset = tokens[open].index;
            index = open - 1;
            count++;
        }
        const part = tokens[index];
        if (!part || !identifier.test(part[0]) || reserved.test(part[0]) ||
            /\w/.test(source[part.index - 1] ?? '') ||
            !horizontalSpace.test(source.slice(part.index + part[0].length, nextOffset))) return;
        parts.push({name: part[0], offset: part.index, indices: count});
        const previous = tokens[index - 1];
        if (previous?.[0] === '->' || previous?.[0] === '::') return;
        if (previous?.[0] !== '.') return parts.reverse();
        if (!horizontalSpace.test(source.slice(previous.index + 1, part.index))) return;
        nextOffset = previous.index;
        index -= 2;
    }
}

function withinIncompleteIndex(tokens: Tokens, dot: number): boolean {
    let closing = 0;
    let unmatched = 0;
    // A member access can be inside a complete index expression, but not
    // inside unfinished brackets in the same statement.
    for (let index = dot - 1; index >= 0; index--) {
        const token = tokens[index][0];
        if (/^[{};]$/.test(token)) break;
        if (token === ']') closing++;
        else if (token === '[') {
            if (closing) closing--;
            else unmatched++;
        }
    }
    for (let index = dot + 1; unmatched && index < tokens.length; index++) {
        const token = tokens[index][0];
        if (/^[{};]$/.test(token)) break;
        if (token === '[') unmatched++;
        else if (token === ']') unmatched--;
    }
    return unmatched > 0;
}

export function hlslMemberAccess(segment: Segment, offset: number): HlslMemberAccess | undefined {
    const cursor = offset - segment.offset;
    if (!Number.isInteger(cursor) || cursor < 0 || cursor > segment.text.length) return;
    // Most completion and definition requests are not member accesses.
    let dotOffset = cursor;
    while (dotOffset > 0 && /[A-Za-z_0-9]/.test(segment.text[dotOffset - 1])) dotOffset--;
    while (dotOffset > 0 && /[ \t]/.test(segment.text[dotOffset - 1])) dotOffset--;
    if (segment.text[dotOffset - 1] !== '.') return;
    const clean = cleanHlsl(segment.text);
    const tokens = hlslTokens(clean);
    let last = tokens.findIndex(token => token.index >= cursor);
    if (last === -1) last = tokens.length;
    let dotIndex = last - 1;
    let field: Tokens[number] | undefined = tokens[last];
    if (tokens[dotIndex]?.[0] !== '.') {
        field = tokens[dotIndex];
        dotIndex--;
        if (!field || cursor > field.index + field[0].length) return;
    } else if (field?.index !== cursor || /^[;),}\]]$/.test(field[0])) {
        field = undefined;
    }
    const dot = tokens[dotIndex];
    if (dot?.[0] !== '.' || (field && !identifier.test(field[0]))) return;
    const start = field?.index ?? cursor;
    const end = field ? start + field[0].length : start;
    if (!horizontalSpace.test(segment.text.slice(dot.index + 1, start))) return;
    const path = receiverPath(segment.text, clean, tokens, dotIndex);
    if (!path || withinIncompleteIndex(tokens, dotIndex)) return;
    const [root, ...parents] = path;
    return {receiver: root.name, receiverOffset: segment.offset + root.offset,
        prefix: segment.text.slice(start, cursor), start: segment.offset + start, end: segment.offset + end,
        ...(root.indices ? {receiverIndices: root.indices} : {}),
        ...(parents.length ? {parents: parents.map(({name, indices}) => ({name, indices}))} : {})};
}

function bracketPairs(tokens: Tokens): Map<number, number> {
    const pairs = new Map<number, number>();
    const stack: {index: number; close: string}[] = [];
    const brackets = new Map([['(', ')'], ['[', ']'], ['{', '}']]);
    for (const [index, match] of tokens.entries()) {
        const token = match[0];
        const close = brackets.get(token);
        if (close) stack.push({index, close});
        else if (token === stack.at(-1)?.close) pairs.set(stack.pop()!.index, index);
    }
    return pairs;
}

function parseFieldStatement(tokens: Tokens, pairs: ReadonlyMap<number, number>,
    segmentOffset: number, from: number, end: number): HlslStructField[] {
    const word = (index: number) => index < end ? tokens[index]?.[0] ?? '' : '';
    let index = from;
    while (word(index) === '[' || modifier.test(word(index))) {
        if (word(index) === '[') {
            const close = pairs.get(index);
            if (close === undefined || close >= end) return [];
            index = close + 1;
        } else index++;
    }
    const typeStart = index;
    if (!identifier.test(word(index)) || reserved.test(word(index))) return [];
    index++;
    while (word(index) === '::' && identifier.test(word(index + 1))) index += 2;
    if (word(index) === '<') {
        let depth = 0;
        do {
            const token = word(index++);
            if (!token || /[(){}[\];]/.test(token)) return [];
            if (token === '<') depth++;
            else if (token === '>') depth--;
        } while (depth);
    }
    const base = tokens.slice(typeStart, index).map(token => token[0]).join('');
    const fields: HlslStructField[] = [];
    while (index < end) {
        const name = tokens[index++];
        if (!identifier.test(name[0]) || reserved.test(name[0])) return [];
        let type = base;
        while (word(index) === '[') {
            const close = pairs.get(index);
            if (close === undefined || close >= end) return [];
            type += tokens.slice(index, close + 1).map(token => token[0]).join('');
            index = close + 1;
        }
        if (word(index) === ':') {
            index++;
            if (!identifier.test(word(index))) return [];
            index++;
        }
        const start = segmentOffset + name.index;
        fields.push({name: name[0], type, start, end: start + name[0].length});
        if (index === end) return fields;
        if (word(index++) !== ',') return [];
    }
    return [];
}

function fieldsIn(tokens: Tokens, pairs: ReadonlyMap<number, number>, from: number,
    end: number, segmentOffset: number): HlslStructField[] {
    const fields: HlslStructField[] = [];
    let start = from;
    let method = false;
    for (let index = from; index < end; index++) {
        const token = tokens[index][0];
        if (token === ';') {
            for (const field of parseFieldStatement(tokens, pairs, segmentOffset, start, index)) fields.push(field);
            start = index + 1;
            method = false;
        } else if (pairs.has(index)) {
            const close = pairs.get(index)!;
            if (token === '(') method = true;
            index = close;
            if (token === '{' && method) {
                start = close + 1;
                method = false;
            }
        }
    }
    return fields;
}

/** Index complete top-level struct definitions. The caller resolves scope and ambiguity. */
export function hlslStructs(segment: Segment, type: string): HlslStruct[] {
    if (!identifier.test(type)) return [];
    const tokens = hlslTokens(cleanHlsl(segment.text));
    const pairs = bracketPairs(tokens);
    const result: HlslStruct[] = [];
    for (let index = 0; index < tokens.length; index++) {
        const word = tokens[index][0];
        if (word === 'struct' && tokens[index + 1]?.[0] === type && tokens[index + 2]?.[0] === '{') {
            const close = pairs.get(index + 2);
            if (close !== undefined && tokens[close + 1]?.[0] === ';') {
                result.push({fields: fieldsIn(tokens, pairs, index + 3, close, segment.offset)});
                index = close + 1;
            }
        } else if (word === '{') {
            const close = pairs.get(index);
            if (close === undefined) break;
            index = close;
        }
    }
    return result;
}
