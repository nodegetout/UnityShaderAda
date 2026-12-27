import {cleanHlsl, hlslTokens} from './hlslSignatures';

export interface HlslIntrinsicCall {
    name: string;
    /** UTF-16 identifier span, relative to the supplied source. */
    start: number;
    end: number;
    callEnd: number;
    argumentCount: number;
    acceptedArities: readonly number[];
}

const identifier = /^[A-Za-z_]\w*$/;
const expressionPrefix = /^(?:return|else|do|case|discard|(?:CG|HLSL)(?:PROGRAM|INCLUDE))$/;
const genericType = /^(?:vector|matrix|(?:RW|RasterizerOrdered)?\w*Buffer|(?:RW|RasterizerOrdered)?Texture\w*|InputPatch|OutputPatch|\w*Stream)$/;
const closes = new Map([['(', ')'], ['[', ']'], ['{', '}'], ['<', '>']]);
interface Frame {
    close: string;
    commas: number;
    hasArgument: boolean;
    invalid: boolean;
    call?: Omit<HlslIntrinsicCall, 'argumentCount' | 'callEnd'>;
}

const incompleteEnd = new Set(['+', '-', '/', '*', '%', '<', '=', '!', '&', '|', '^', '~', '?', ':', '::', '->', '.']);

function argumentEndsAt(tokens: ReturnType<typeof hlslTokens>, index: number): boolean {
    const last = tokens[index - 1];
    if (!last || !incompleteEnd.has(last[0])) return true;
    const before = tokens[index - 2];
    if (last[0] === '.' && before && /^\d$/.test(before[0]) && before.index + 1 === last.index) return true;
    return (last[0] === '+' || last[0] === '-') && before?.[0] === last[0] && before.index + 1 === last.index;
}

/** Require an adjacent opener for user-defined templates to avoid matching comparisons. */
function isGeneric(tokens: ReturnType<typeof hlslTokens>, index: number): boolean {
    const type = tokens[index - 1]?.[0];
    if (!type || !identifier.test(type)) return false;
    const adjacent = tokens[index - 1].index + type.length === tokens[index].index;
    if (adjacent && genericType.test(type)) return true;
    let depth = 1;
    for (let next = index + 1; next < Math.min(tokens.length, index + 129); next++) {
        const token = tokens[next][0];
        if (token === '<') depth++;
        else if (token === '>') {
            if (--depth === 0) return genericType.test(type) || (adjacent && tokens[next + 1]?.[0] === '(');
        } else if (!/^[A-Za-z_0-9]+$|^::$|^,$/.test(token)) return false;
    }
    return false;
}

/** Detect complete direct calls only. The lookup controls which names are in scope. */
export function hlslIntrinsicCalls(
    source: string,
    lookup: (name: string) => readonly number[] | undefined,
): HlslIntrinsicCall[] {
    // HLSL splices continued lines before interpreting directives and line comments.
    const clean = cleanHlsl(source.replace(/\\\r?\n/g, splice => ' '.repeat(splice.length)), true);
    const tokens = hlslTokens(clean);
    const frames: Frame[] = [];
    const found: HlslIntrinsicCall[] = [];
    const genericClosers = new Set<number>();
    for (let index = 0; index < tokens.length; index++) {
        const match = tokens[index];
        const token = match[0];
        const frame = frames.at(-1);
        if (token === '"') {
            // A bare quote is an incomplete string. Its remainder cannot contain calls.
            const lineEnd = clean.indexOf('\n', match.index);
            if (frame) frame.invalid = true;
            if (lineEnd < 0) break;
            while (tokens[index + 1]?.index < lineEnd) index++;
            continue;
        }
        const close = closes.get(token);
        if (close && (token !== '<' || isGeneric(tokens, index))) {
            const next: Frame = {close, commas: 0, hasArgument: false, invalid: false};
            const name = tokens[index - 1]?.[0];
            const prefix = tokens[index - 2]?.[0] ?? '';
            if (token === '(' && name && identifier.test(name) &&
                !['.', '->', '::'].includes(prefix) && !genericClosers.has(index - 2) &&
                (!identifier.test(prefix) || expressionPrefix.test(prefix))) {
                const acceptedArities = lookup(name);
                if (acceptedArities?.length) {
                    const start = tokens[index - 1].index;
                    next.call = {name, start, end: start + name.length, acceptedArities};
                }
            }
            frames.push(next);
        } else if (token === frame?.close) {
            frames.pop();
            if (token === '>') genericClosers.add(index);
            const complete = !frame.invalid && (frame.close !== ')' ||
                (frame.hasArgument ? argumentEndsAt(tokens, index) : frame.commas === 0));
            if (complete && frame.call && tokens[index + 1]?.[0] !== '{' &&
                !/^[ \t]*#/m.test(source.slice(frame.call.start, match.index))) {
                found.push({...frame.call, callEnd: match.index + 1, argumentCount: frame.hasArgument ? frame.commas + 1 : 0});
            }
            const parent = frames.at(-1);
            if (parent) {
                parent.hasArgument = true;
                if (!complete && parent.close !== '}') parent.invalid = true;
            }
        } else if (token === ')' || token === ']' || token === '}' || token === ';') {
            // A statement boundary recovers from an unfinished expression.
            while (frames.length && frames.at(-1)?.close !== '}') frames.pop();
            if (token === '}') frames.pop();
        } else if (token === ',' && frame?.close === ')') {
            frame.commas++;
            if (!frame.hasArgument || !argumentEndsAt(tokens, index)) frame.invalid = true;
            frame.hasArgument = false;
        } else if (frame) {
            frame.hasArgument = true;
        }
    }
    return found.sort((left, right) => left.start - right.start);
}
