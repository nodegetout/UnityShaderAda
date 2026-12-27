import {cleanHlsl, hlslTokens} from './hlslSignatures';
import type {Segment} from './shader';

export interface HlslMemberAccess {
    receiver: string;
    receiverOffset: number;
    receiverIndices?: number;
    receiverCall?: true;
    receiverStart?: number;
    parents?: {name: string; indices: number}[];
    prefix: string;
    start: number;
    end: number;
}

export interface HlslStructField {
    name: string;
    type: string;
    start: number;
    end: number;
}

export interface HlslStructMethod {
    name: string;
    start: number;
    body: number;
    end: number;
    static: boolean;
}

export interface HlslStruct {
    type: string;
    start: number;
    end: number;
    fields: HlslStructField[];
    hasMethods?: true;
    methods?: HlslStructMethod[];
    unparsedMembers?: true;
}

export interface HlslMemberSite {
    start: number;
    end: number;
    access?: HlslMemberAccess;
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

function receiverOpener(source: string, clean: string, tokens: Tokens, close: number): number | undefined {
    const end = tokens[close].index + 1;
    const indexed = tokens[close][0] === ']';
    const expected = [indexed ? '[' : '('];
    const last = tokens[close - 1];
    if (!last || (indexed && incompleteIndexTail.test(last[0]) &&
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
                if (!indexed || source.slice(match.index, end) === clean.slice(match.index, end)) return index;
                return;
            }
        } else if (/^[{};#]$/.test(token)) return;
    }
}

function receiverPath(source: string, clean: string, tokens: Tokens, dot: number) {
    const parts: {name: string; offset: number; indices: number; call?: true; start?: number}[] = [];
    let index = dot - 1;
    let nextOffset = tokens[dot].index;
    while (index >= 0 && parts.length < maxPathParts) {
        let count = 0;
        while (tokens[index]?.[0] === ']') {
            const end = tokens[index].index + 1;
            if (count >= maxIndices || !horizontalSpace.test(source.slice(end, nextOffset))) return;
            const open = receiverOpener(source, clean, tokens, index);
            if (open === undefined) return;
            nextOffset = tokens[open].index;
            index = open - 1;
            count++;
        }
        const call = tokens[index]?.[0] === ')';
        if (call) {
            if (count || !horizontalSpace.test(source.slice(tokens[index].index + 1, nextOffset))) return;
            const open = receiverOpener(source, clean, tokens, index);
            if (open === undefined) return;
            nextOffset = tokens[open].index;
            index = open - 1;
        }
        const part = tokens[index];
        if (!part || !identifier.test(part[0]) || reserved.test(part[0]) ||
            /\w/.test(source[part.index - 1] ?? '') ||
            !horizontalSpace.test(source.slice(part.index + part[0].length, nextOffset))) return;
        parts.push({name: part[0], offset: part.index, indices: count, ...(call ? {call: true} : {})});
        const previous = tokens[index - 1];
        if (previous?.[0] === '::' && call) {
            let first = index;
            while (tokens[first - 1]?.[0] === '::') {
                first--;
                const qualifier = tokens[first - 1];
                if (!identifier.test(qualifier?.[0] ?? '') || reserved.test(qualifier[0])) break;
                first--;
            }
            if (['.', '->'].includes(tokens[first - 1]?.[0] ?? '')) return;
            parts[parts.length - 1].start = tokens[first].index;
            return parts.reverse();
        }
        if (previous?.[0] === '->' || previous?.[0] === '::' || (call && previous?.[0] === '.')) return;
        if (previous?.[0] !== '.') return parts.reverse();
        if (!horizontalSpace.test(source.slice(previous.index + 1, part.index))) return;
        nextOffset = previous.index;
        index -= 2;
    }
}

function incompleteIndices(tokens: Tokens): {start: number; end: number}[] {
    const unmatched: number[] = [];
    const ranges: {start: number; end: number}[] = [];
    for (const [index, match] of tokens.entries()) {
        const word = match[0];
        if (word === '[') unmatched.push(index);
        else if (word === ']') unmatched.pop();
        else if (/^[{};]$/.test(word)) {
            if (unmatched.length) ranges.push({start: unmatched[0], end: index});
            unmatched.length = 0;
        }
    }
    if (unmatched.length) ranges.push({start: unmatched[0], end: tokens.length});
    return ranges;
}

function memberAtDot(segment: Segment, clean: string, tokens: Tokens, dot: number,
    cursor: number, start: number, end: number): HlslMemberAccess | undefined {
    if (!horizontalSpace.test(segment.text.slice(tokens[dot].index + 1, start))) return;
    const path = receiverPath(segment.text, clean, tokens, dot);
    if (!path) return;
    const [root, ...parents] = path;
    return {receiver: root.name, receiverOffset: segment.offset + root.offset,
        ...(root.start === undefined ? {} : {receiverStart: segment.offset + root.start}),
        prefix: segment.text.slice(start, cursor), start: segment.offset + start, end: segment.offset + end,
        ...(root.indices ? {receiverIndices: root.indices} : {}),
        ...(root.call ? {receiverCall: true} : {}),
        ...(parents.length ? {parents: parents.map(({name, indices}) => ({name, indices}))} : {})};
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
    if (incompleteIndices(tokens).some(range => range.start < dotIndex && dotIndex < range.end)) return;
    return memberAtDot(segment, clean, tokens, dotIndex, cursor, start, end);
}

/** Explicit member-name sites, including unresolved sites that should block unsafe edits. */
export function hlslMemberSites(segment: Segment, name: string): HlslMemberSite[] {
    if (!identifier.test(name)) return [];
    const clean = cleanHlsl(segment.text);
    const tokens = hlslTokens(clean);
    const incomplete = incompleteIndices(tokens);
    const sites: HlslMemberSite[] = [];
    let range = 0;
    for (const [index, field] of tokens.entries()) {
        if (field[0] !== name) continue;
        const dot = index - 1;
        const operator = tokens[dot]?.[0];
        const preceding = tokens[dot - 1]?.[0] ?? '';
        if ((operator !== '.' && operator !== '->') ||
            (!identifier.test(preceding) && preceding !== ')' && preceding !== ']' && preceding !== '.')) continue;
        const start = field.index;
        const end = start + name.length;
        while (incomplete[range] && incomplete[range].end <= dot) range++;
        const access = operator === '.' && tokens[index + 1]?.[0] !== '(' &&
            (!incomplete[range] || dot <= incomplete[range].start)
            ? memberAtDot(segment, clean, tokens, dot, end, start, end)
            : undefined;
        sites.push({start: segment.offset + start, end: segment.offset + end, ...(access ? {access} : {})});
    }
    return sites;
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
    end: number, segmentOffset: number): Pick<HlslStruct, 'fields' | 'hasMethods' | 'methods' | 'unparsedMembers'> {
    const fields: HlslStructField[] = [];
    const methods: HlslStructMethod[] = [];
    let hasMethods = false;
    let unparsedMembers = false;
    let start = from;
    let parameters: number | undefined;
    for (let index = from; index < end; index++) {
        const token = tokens[index][0];
        if (token === ';') {
            const declarations = parseFieldStatement(tokens, pairs, segmentOffset, start, index);
            fields.push(...declarations);
            if (start < index && (!declarations.length || tokens.slice(start, index).some(item => item[0] === 'static')))
                unparsedMembers = true;
            start = index + 1;
            parameters = undefined;
        } else if (pairs.has(index)) {
            const close = pairs.get(index)!;
            if (token === '(') {
                parameters ??= index;
                hasMethods = true;
            }
            if (token === '{') {
                const name = parameters === undefined ? undefined : tokens[parameters - 1];
                const prefix = name && tokens.slice(start, parameters! - 1).map(item => item[0]);
                const tail = parameters === undefined ? [] : tokens.slice(pairs.get(parameters)! + 1, index).map(item => item[0]);
                if (name && identifier.test(name[0]) && prefix?.length && prefix.every(word => identifier.test(word)) &&
                    (!tail.length || (tail.length === 2 && tail[0] === ':' && identifier.test(tail[1])))) {
                    methods.push({name: name[0], start: segmentOffset + tokens[start].index,
                        body: segmentOffset + tokens[index].index, end: segmentOffset + tokens[close].index + 1,
                        static: prefix.includes('static')});
                } else unparsedMembers = true;
                start = close + 1;
                parameters = undefined;
            }
            index = close;
        }
    }
    return {fields, ...(hasMethods ? {hasMethods: true} : {}), ...(methods.length ? {methods} : {}),
        ...(unparsedMembers ? {unparsedMembers: true} : {})};
}

/** Index complete top-level struct definitions. The caller resolves scope and ambiguity. */
export function hlslStructs(segment: Segment, type?: string): HlslStruct[] {
    if (type !== undefined && !identifier.test(type)) return [];
    const tokens = hlslTokens(cleanHlsl(segment.text));
    const pairs = bracketPairs(tokens);
    const result: HlslStruct[] = [];
    for (let index = 0; index < tokens.length; index++) {
        const word = tokens[index][0];
        const name = tokens[index + 1]?.[0] ?? '';
        if (word === 'struct' && identifier.test(name) && (type === undefined || name === type) &&
            tokens[index + 2]?.[0] === '{') {
            const close = pairs.get(index + 2);
            if (close !== undefined && tokens[close + 1]?.[0] === ';') {
                result.push({type: name, start: segment.offset + tokens[index].index,
                    end: segment.offset + tokens[close + 1].index + 1,
                    ...fieldsIn(tokens, pairs, index + 3, close, segment.offset)});
                index = close + 1;
            }
        } else if (word === '{' || word === '(' || word === '[') {
            const close = pairs.get(index);
            if (close === undefined) break;
            index = close;
        }
    }
    return result;
}

export function hlslMethodAt(segment: Segment, offset: number, structs?: readonly HlslStruct[]) {
    if (!structs && !segment.text.includes('struct')) return;
    for (const owner of structs ?? hlslStructs(segment)) {
        if (offset < owner.start || offset >= owner.end) continue;
        const method = owner.methods?.find(method => method.start <= offset && offset < method.end);
        if (method) return {owner, method, segment: {offset: method.start,
            text: segment.text.slice(method.start - segment.offset, method.end - segment.offset)}};
    }
}
