import {withoutComments} from './shader';
import {expandPreprocessorTokens, isFunctionMacro, macroDefinition} from './preprocessorMacros';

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
    const expanded = expandPreprocessorTokens(source, macros, true);
    if (!expanded || expanded.length > 512) return undefined;
    const input: string[] = expanded;
    const isName = (token?: string) => /^[A-Za-z_]\w*$/.test(token ?? '');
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
        if (isName(token)) {
            const value = macros.get(token);
            return value === undefined || isFunctionMacro(value) ? 0n : undefined;
        }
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
    include?: (specifier: string, offset: number, macros: ReadonlyMap<string,string>, pragmas: boolean,
        computed?: {start: number; end: number}) => Promise<ReadonlyMap<string,string> | undefined>,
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
    const splices = /\\(?:\r\n|\r|\n)/g;
    const seen = withoutComments(source.replace(splices, splice => ' '.repeat(splice.length)));
    for (const match of source.matchAll(/(?:\\(?:\r\n|\r|\n)|[^\r\n])*(?:\r?\n|\r|$)/g)) {
        const original = match[0];
        if (!original.length) continue;
        const start = match.index!;
        const end = start + original.length;
        if (captureOffset !== undefined && captureOffset >= start && captureOffset < end)
            macrosAtOffset = new Map(macros);
        let logical = '';
        let previousEnd = start;
        const continuations = [...original.matchAll(splices)];
        for (const splice of continuations) {
            const at = start + splice.index;
            logical += seen.slice(previousEnd, at);
            previousEnd = at + splice[0].length;
        }
        logical += seen.slice(previousEnd, end);
        const code = logical.trim();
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
                else macros.set(name, macroDefinition(value));
            }
        } else if (active !== false && include && (kind === 'include' || kind === 'include_with_pragmas')) {
            const literal = /^(?:"([^"\r\n\0]+)"|<([^>\r\n\0]+)>)$/.exec(argument);
            let specifier = literal?.[1] ?? literal?.[2];
            let computed: {start: number; end: number} | undefined;
            if (active === true && !literal && kind === 'include' && raw && argument) {
                const tokens = expandPreprocessorTokens(argument, macros);
                if (tokens?.length === 1) specifier = /^"([^"\r\n\0]+)"$/.exec(tokens[0])?.[1];
                if (specifier) {
                    const physicalOffset = (position: number) => {
                        for (const splice of continuations) {
                            if (position < splice.index) break;
                            position += splice[0].length;
                        }
                        return start + position;
                    };
                    const codeStart = logical.indexOf(code);
                    computed = {start: physicalOffset(codeStart + code.length - argument.length),
                        end: physicalOffset(codeStart + code.length)};
                }
            }
            const result = active === true && specifier && await include(specifier, seen.indexOf('#', start),
                new Map(macros), kind === 'include_with_pragmas', computed);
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
