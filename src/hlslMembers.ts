import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';

export interface HlslMemberAccess {
    receiver: string;
    receiverOffset: number;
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

export function hlslMemberAccess(segment: Segment, offset: number): HlslMemberAccess | undefined {
    const cursor = offset - segment.offset;
    if (!Number.isInteger(cursor) || cursor < 0 || cursor > segment.text.length) return;
    // Most completion and definition requests are not member accesses.
    let dotOffset = cursor;
    while (dotOffset > 0 && /[A-Za-z_0-9]/.test(segment.text[dotOffset - 1])) dotOffset--;
    while (dotOffset > 0 && /[ \t]/.test(segment.text[dotOffset - 1])) dotOffset--;
    if (segment.text[dotOffset - 1] !== '.') return;
    const tokens = hlslTokens(cleanHlsl(segment.text));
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
    const receiver = tokens[dotIndex - 1];
    if (dot?.[0] !== '.' || !receiver || !identifier.test(receiver[0]) || reserved.test(receiver[0]) ||
        /[\w.]/.test(segment.text[receiver.index - 1] ?? '') ||
        ['.', '->', '::'].includes(tokens[dotIndex - 2]?.[0])) return;
    if (field && !identifier.test(field[0])) return;
    const start = field?.index ?? cursor;
    const end = field ? start + field[0].length : start;
    if (!horizontalSpace.test(segment.text.slice(receiver.index + receiver[0].length, dot.index)) ||
        !horizontalSpace.test(segment.text.slice(dot.index + 1, start))) return;
    return {receiver: receiver[0], receiverOffset: segment.offset + receiver.index,
        prefix: segment.text.slice(start, cursor), start: segment.offset + start, end: segment.offset + end};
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
