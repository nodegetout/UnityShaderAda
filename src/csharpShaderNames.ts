type Style = 'regular' | 'verbatim';
interface Literal {
    text: string;
    start: number;
    end: number;
    style: Style;
    closed: boolean;
}
interface Token {
    value: string;
    literal?: Literal;
}

export function encodeCsharpShaderName(name: string, style: Style): string {
    return style === 'verbatim' ? name.replace(/"/g, '""')
        : name.replace(/["\\\u0000-\u001f\u0085\u2028\u2029]/g, char => char === '"' || char === '\\'
            ? '\\' + char : '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

function decode(text: string, style: Style): string | undefined {
    if (style === 'verbatim') return text.replace(/""/g, '"');
    const escapes: Record<string, string> = {
        "'": "'", '"': '"', '\\': '\\', '0': '\0', a: '\x07', b: '\b', e: '\x1b',
        f: '\f', n: '\n', r: '\r', t: '\t', v: '\v'
    };
    let result = '';
    for (let index = 0; index < text.length; index++) {
        if (text[index] !== '\\') {
            result += text[index];
            continue;
        }
        const tail = text.slice(++index);
        // C# distinguishes the widths of lower-case u and upper-case U.
        const unicode = /^(?:x([\da-fA-F]{1,4})|u([\da-fA-F]{4})|U([\da-fA-F]{8}))/.exec(tail);
        if (unicode) {
            const value = parseInt(unicode[1] ?? unicode[2] ?? unicode[3], 16);
            if (value > 0x10ffff || (unicode[3] && value >= 0xd800 && value <= 0xdfff)) return;
            result += String.fromCodePoint(value);
            index += unicode[0].length - 1;
        } else {
            const escaped = escapes[text[index]];
            if (escaped === undefined) return;
            result += escaped;
        }
    }
    return result;
}

function lex(source: string): Token[] {
    const tokens: Token[] = [];
    let index = 0;
    function quoted(open: number, style: Style, delimiter: string, interpolation: boolean): {end: number; closed: boolean} {
        for (let i = open + 1; i < source.length; i++) {
            const char = source[i];
            if (style === 'regular') {
                if (char === '\r' || char === '\n') return {end: i, closed: false};
                if (char === '\\') {
                    if ('\r\n'.includes(source[i + 1] ?? '')) return {end: i + 1, closed: false};
                    i++;
                    continue;
                }
            }
            if (char === delimiter) {
                if (style === 'verbatim' && source[i + 1] === '"') i++;
                else return {end: i, closed: true};
            } else if (interpolation && char === '{') {
                if (source[i + 1] === '{') i++;
                else {
                    i = interpolationEnd(i + 1);
                    if (i >= source.length) return {end: source.length, closed: false};
                }
            }
        }
        return {end: source.length, closed: false};
    }

    function interpolationEnd(start: number): number {
        let depth = 1;
        for (let i = start; i < source.length; i++) {
            const end = commentEnd(i);
            if (end !== undefined) {
                i = end - 1;
                continue;
            }
            const string = quotedToken(i);
            if (string) {
                i = string.next - 1;
                continue;
            }
            if (source[i] === '{') depth++;
            if (source[i] === '}' && --depth === 0) return i;
        }
        return source.length;
    }

    function commentEnd(start: number): number | undefined {
        if (source.startsWith('//', start)) {
            const end = source.indexOf('\n', start);
            return end < 0 ? source.length : end;
        }
        if (source.startsWith('/*', start)) {
            const end = source.indexOf('*/', start + 2);
            return end < 0 ? source.length : end + 2;
        }
    }

    function quotedToken(start: number): {literal?: Literal; next: number} | undefined {
        const head = /^(\$+@?|@\$?|)(""+"|"|')/.exec(source.slice(start, start + 80));
        if (!head) return;
        const [, marker, quote] = head;
        const open = start + marker.length;
        if (quote.length >= 3) {
            const end = source.indexOf(quote, open + quote.length);
            return {next: end < 0 ? source.length : end + quote.length};
        }
        const style = marker.includes('@') ? 'verbatim' : 'regular';
        const interpolation = marker.includes('$');
        const {end, closed} = quoted(open, style, quote, interpolation);
        return {
            next: end + Number(closed),
            literal: quote === '"' && !interpolation
                ? {text: source.slice(open + 1, end), start: open + 1, end, closed, style}
                : undefined
        };
    }

    while (index < source.length) {
        if (/\s/.test(source[index])) {
            index++;
            continue;
        }
        const comment = commentEnd(index);
        if (comment !== undefined) {
            index = comment;
            continue;
        }
        const string = quotedToken(index);
        if (string) {
            tokens.push({value: '', literal: string.literal});
            index = string.next;
            continue;
        }
        const identifier = /^@?[A-Za-z_]\w*|^::/.exec(source.slice(index));
        const value = identifier?.[0] ?? source[index];
        tokens.push({value: value.replace(/^@(?=\w)/, '')});
        index += value.length;
    }
    return tokens;
}

function shaderFindArguments(source: string): Literal[][] {
    const tokens = lex(source);
    const word = (index: number) => tokens[index]?.value;
    const unityUsing = tokens.some((token, i) => token.value === 'using' &&
        (word(i + 1) === 'UnityEngine' && word(i + 2) === ';' ||
            word(i + 1) === 'global' && word(i + 2) === '::' && word(i + 3) === 'UnityEngine' && word(i + 4) === ';'));
    // This lexical fallback treats potential Shader shadows anywhere in the file conservatively.
    const shadowed = tokens.some((token, i) => token.value === 'Shader' &&
        (/^(?:class|struct|record|interface|enum|namespace|using)$/.test(word(i - 1) ?? '') ||
            /^\w+$/.test(word(i - 1) ?? '') && /^(?:=|;|,|\)|\{|\[|\()$/.test(word(i + 1) ?? '')));

    function argument(start: number) {
        let cursor = start;
        const literals: Literal[] = [];
        function expression(depth: number): boolean {
            if (depth > 32) return false;
            do {
                if (word(cursor) === '(') {
                    cursor++;
                    if (!expression(depth + 1)) return false;
                    if (!literals.at(-1)?.closed) return true;
                    if (word(cursor++) !== ')') return false;
                } else {
                    const literal = tokens[cursor++]?.literal;
                    if (!literal) return false;
                    literals.push(literal);
                    if (!literal.closed) return true;
                }
                if (word(cursor) !== '+') return true;
                cursor++;
            } while (cursor < tokens.length);
            return false;
        }
        if (expression(0) && (!literals.at(-1)?.closed || word(cursor) === ')' || cursor === tokens.length)) return literals;
    }

    const result: Literal[][] = [];
    for (const [i, token] of tokens.entries()) {
        if (token.value !== 'Shader' || word(i + 1) !== '.' || word(i + 2) !== 'Find' || word(i + 3) !== '(') continue;
        const qualified = word(i - 1) === '.' && word(i - 2) === 'UnityEngine' &&
            (word(i - 3) === '::' ? word(i - 4) === 'global' : word(i - 3) !== '.');
        const unqualified = unityUsing && !shadowed && word(i - 1) !== '.' && word(i - 1) !== '::';
        if (!qualified && !unqualified) continue;
        const named = word(i + 4) === 'name' && word(i + 5) === ':';
        const literals = argument(i + (named ? 6 : 4));
        if (literals) result.push(literals);
    }
    return result;
}

export interface CsharpShaderNamePart {
    name: string;
    start: number;
    end: number;
    style: Style;
}

export interface CsharpShaderName {
    name: string;
    start: number;
    end: number;
    style: Style | 'expression';
    parts?: CsharpShaderNamePart[];
    expressionStart?: number;
    expressionEnd?: number;
    renameBlocked?: boolean;
}

export interface CsharpShaderCompletionPart {
    start: number;
    end: number;
    style: Style;
    before: string;
    after: string;
}

export function completeCsharpShaderPart(source: string, offset: number, part: CsharpShaderCompletionPart) {
    const prefix = decode(source.slice(part.start, offset), part.style);
    if (prefix !== undefined) return {...part, prefix: part.before + prefix};
}

export function csharpShaderNames(source: string): CsharpShaderName[] {
    return shaderFindArguments(source).flatMap(literals => {
        const parts: CsharpShaderNamePart[] = [];
        for (const {text, closed, start, end, style} of literals) {
            const name = closed ? decode(text, style) : undefined;
            if (name === undefined) return [];
            parts.push({name, start, end, style});
        }
        const [first] = parts;
        if (parts.length === 1) return first.name ? [first] : [];
        const name = parts.map(part => part.name).join('');
        return name ? [{...first, name, end: parts.at(-1)!.end, parts}] : [];
    });
}

export function csharpShaderNameCompletion(source: string, offset: number):
    {prefix: string; start: number; end: number; style: Style; before?: string; after?: string} | undefined {
    for (const literals of shaderFindArguments(source)) {
        const active = literals.findIndex(({start, end}) => start <= offset && offset <= end);
        if (active < 0) continue;
        const {start, end, style} = literals[active];
        const prefix = decode(source.slice(start, offset), style);
        if (prefix === undefined) return;
        if (literals.length === 1) return {prefix, start, end, style};
        const otherParts = literals.map(({text, closed, style}, index) => index === active || !closed
            ? undefined : decode(text, style));
        if (otherParts.some((name, index) => index !== active && name === undefined)) return;
        const before = otherParts.slice(0, active).join('');
        const after = otherParts.slice(active + 1).join('');
        return {prefix: before + prefix, before, after, start, end, style};
    }
}

export function renameCsharpShaderParts(parts: readonly CsharpShaderNamePart[], name: string) {
    const characters = [...name];
    let offset = 0;
    return parts.map(({name: current, start, end, style}, index) => {
        const limit = index === parts.length - 1 ? characters.length : offset + [...current].length;
        const text = encodeCsharpShaderName(characters.slice(offset, limit).join(''), style);
        offset = limit;
        return {start, end, text};
    });
}

export function declaresCsharpShaderType(source: string) {
    const tokens = lex(source);
    return tokens.some((token, i) => token.value === 'Shader' &&
        /^(?:class|struct|record|interface|enum)$/.test(tokens[i - 1]?.value ?? ''));
}
