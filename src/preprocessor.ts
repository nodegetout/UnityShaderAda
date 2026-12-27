import {withoutComments} from './shader';

export const unknownMacro = '\0';
type Truth = boolean | undefined;
const and = (a: Truth, b: Truth): Truth => a === false || b === false ? false : a === true && b === true ? true : undefined;
const not = (a: Truth): Truth => a === undefined ? undefined : !a;

function defined(name: string, macros: ReadonlyMap<string,string>): Truth {
    return macros.get(name) === unknownMacro ? undefined : macros.has(name);
}

const levels = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==','!='], ['<','>','<=','>='], ['<<','>>'], ['+','-'], ['*','/','%']];
function apply(operator: string, a?: bigint, b?: bigint): bigint | undefined {
    if (operator === '&&' && (a === 0n || b === 0n)) return 0n;
    if (operator === '||' && ((a !== undefined && a !== 0n) || (b !== undefined && b !== 0n))) return 1n;
    if (a === undefined || b === undefined) return;
    switch (operator) {
        case '||': case '&&': return BigInt(operator === '||' ? a !== 0n || b !== 0n : a !== 0n && b !== 0n);
        case '|': return a | b;
        case '^': return a ^ b;
        case '&': return a & b;
        case '==': return BigInt(a === b);
        case '!=': return BigInt(a !== b);
        case '<': return BigInt(a < b);
        case '>': return BigInt(a > b);
        case '<=': return BigInt(a <= b);
        case '>=': return BigInt(a >= b);
        case '<<': return b >= 0n && b < 64n ? a << b : undefined;
        case '>>': return b >= 0n && b < 64n ? a >> b : undefined;
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return b ? a / b : undefined;
        case '%': return b ? a % b : undefined;
    }
}

function evaluate(source: string, macros: ReadonlyMap<string,string>): Truth {
    const tokens = (text: string) => text.match(/0[xX][0-9a-fA-F]+[uUlL]*|0[bB][01]+[uUlL]*|\d+[uUlL]*|[A-Za-z_]\w*|&&|\|\||==|!=|<=|>=|<<|>>|[^\s]/g) ?? [];
    const input: string[] = [];
    const isName = (token?: string) => /^[A-Za-z_]\w*$/.test(token ?? '');
    function expand(values: string[], expanded: Set<string>): boolean {
        for (let i = 0; i < values.length; i++) {
            const token = values[i];
            input.push(token);
            if (input.length > 4096) return false;
            if (token === 'defined') {
                if (values[i+1] === '(') input.push(...values.slice(i+1, (i+=3)+1));
                else if (values[i+1]) input.push(values[++i]);
                continue;
            }
            const value = macros.get(token);
            if (!isName(token) || !value || value.startsWith('\0') || expanded.has(token)) continue;
            if (expanded.size >= 32) return false;
            input.pop();
            if (!expand(tokens(value), new Set([...expanded, token]))) return false;
        }
        return true;
    }
    if (!expand(tokens(source), new Set()) || input.length > 512) return undefined;
    let index = 0;
    let valid = true;
    function primary(): bigint | undefined {
        const token = input[index++];
        if (token === 'defined') {
            const bracket = input[index] === '(';
            if (bracket) index++;
            const name = input[index++];
            if (!isName(name) || (bracket && input[index++] !== ')')) valid = false;
            const result = defined(name, macros);
            return result === undefined ? undefined : BigInt(result);
        }
        if (token === '(') {
            const result = expression(0);
            if (input[index++] !== ')') valid = false;
            return result;
        }
        if (['!','~','+','-'].includes(token)) {
            const value = primary();
            if (value === undefined) return;
            if (token === '!') return BigInt(value === 0n);
            if (token === '~') return ~value;
            return token === '-' ? -value : value;
        }
        if (isName(token)) return macros.has(token) ? undefined : 0n;
        if (/^\d/.test(token ?? '')) {
            const number = token.replace(/[uUlL]+$/, '');
            try { return BigInt(/^0[0-7]+$/.test(number) ? '0o' + number.slice(1) : number); }
            catch { valid = false; return; }
        }
        valid = false;
    }
    function expression(level: number): bigint | undefined {
        if (level === levels.length) return primary();
        let value = expression(level + 1);
        while (levels[level].includes(input[index])) {
            const op = input[index++];
            value = apply(op, value, expression(level + 1));
        }
        return value;
    }
    const result = expression(0);
    return valid && index === input.length && result !== undefined ? result !== 0n : undefined;
}

interface Frame {
    parent: Truth;
    remaining: Truth;
    macros: Map<string,string>;
    uncertain: Set<string>;
    seenElse: boolean;
}

export async function analyzePreprocessor(source: string, initial: ReadonlyMap<string,string>,
    include?: (specifier: string, offset: number, macros: ReadonlyMap<string,string>, pragmas: boolean) => Promise<ReadonlyMap<string,string> | undefined>,
    captureOffset?: number,
    onPragma?: (text: string, possible: boolean) => void) {
    let macros = new Map(initial);
    const macroNames = new Set(macros.keys());
    const frames: Frame[] = [];
    const inactive: {start:number; end:number}[] = [];
    const inactiveDirectives: number[] = [];
    const nestedInactiveDirectives: number[] = [];
    const uncertain: {start:number; end:number}[] = [];
    const parts: string[] = [];
    let macrosAtOffset: Map<string,string> | undefined;
    let active: Truth = true;
    let complete = true;
    const blank = (text: string) => text.replace(/[^\r\n]/g, ' ');
    const seen = withoutComments(source.replace(/\\\r?\n/g, splice => ' '.repeat(splice.length)));
    for (const match of source.matchAll(/(?:\\\r?\n|[^\r\n])*(?:\r?\n|\r|$)/g)) {
        const original = match[0];
        if (!original.length) continue;
        const start = match.index!;
        const end = start + original.length;
        if (captureOffset !== undefined && captureOffset >= start && captureOffset < end)
            macrosAtOffset = new Map(macros);
        const code = seen.slice(start, end).trim();
        const directive = /^#\s*([A-Za-z_]\w*)\b(.*)$/.exec(code);
        const [,kind,raw] = directive ?? [];
        const argument = raw?.trim() ?? '';
        if (kind === 'pragma' && active !== false) onPragma?.(code, active === undefined);
        const frame = frames.at(-1);
        const previous = active;
        let control = false;
        if (kind === 'if' || kind === 'ifdef' || kind === 'ifndef') {
            const condition = kind === 'if' ? evaluate(argument, macros) :
                /^[A-Za-z_]\w*$/.test(argument) ? defined(argument, macros) : undefined;
            const chosen = kind === 'ifndef' ? not(condition) : condition;
            frames.push({parent: active, remaining: not(chosen), macros: new Map(macros), uncertain: new Set(), seenElse: false});
            active = and(active, chosen);
            control = true;
        } else if (frame && (kind === 'elif' || kind === 'else')) {
            if (frame.seenElse) complete = false;
            frame.seenElse ||= kind === 'else';
            if (previous === undefined) macros = new Map(frame.macros);
            const condition = kind === 'else' ? true : evaluate(argument, frame.macros);
            active = and(frame.parent, and(frame.remaining, condition));
            frame.remaining = and(frame.remaining, not(condition));
            control = true;
        } else if (frame && kind === 'endif') {
            if (previous === undefined) macros = new Map(frame.macros);
            for (const name of frame.uncertain) macros.set(name, unknownMacro);
            active = frame.parent;
            frames.pop();
            control = true;
        } else if (kind === 'elif' || kind === 'else' || kind === 'endif') {
            complete = false;
        } else if (active !== false && (kind === 'define' || kind === 'undef')) {
            const declaration = /^([A-Za-z_]\w*)(.*)$/.exec(argument);
            if (declaration) {
                const [,name,value] = declaration;
                macroNames.add(name);
                if (active === undefined) {
                    for (const enclosing of frames) enclosing.uncertain.add(name);
                    macros.set(name, unknownMacro);
                } else if (kind === 'undef') macros.delete(name);
                else macros.set(name, value.startsWith('(') ? '\0function' : value.trim());
            }
        } else if (active !== false && include && (kind === 'include' || kind === 'include_with_pragmas')) {
            const locator = /^(?:"([^"]+)"|<([^>]+)>)$/.exec(argument);
            const result = active === true && locator &&
                await include(locator[1] ?? locator[2], start + original.indexOf('#'), new Map(macros), kind === 'include_with_pragmas');
            if (result) macros = new Map(result);
            else complete = false;
        }
        if (control && kind !== 'endif' && active === false) {
            // Nested directives are evidence of inactivity without a second hint.
            const directives = frames.at(-1)?.parent === true ? inactiveDirectives : nestedInactiveDirectives;
            directives.push(seen.indexOf('#', start));
        }
        if (!control && active !== true) {
            const target = active === false ? inactive : uncertain;
            const last = target.at(-1);
            if (last?.end === start) last.end = end;
            else target.push({start,end});
        }
        const ambiguousDirective = active === undefined && (kind === 'define' || kind === 'undef');
        parts.push(control || ambiguousDirective || active === false ? blank(original) : original);
    }
    if (captureOffset === source.length) macrosAtOffset = new Map(macros);
    return {text: parts.join(''), inactive, inactiveDirectives, nestedInactiveDirectives, uncertain, macros, macrosAtOffset, macroNames,
        complete: complete && !frames.length};
}
