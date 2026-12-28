import {withoutComments} from './shader';
import {computedIncludeSpecifier, expandPreprocessorTokens, isFunctionMacro, literalIncludeSpecifier, macroDefinition} from './preprocessorMacros';

export const unknownMacro = '\0';
type Truth = boolean | undefined;
const and = (a: Truth, b: Truth): Truth => a === false || b === false ? false : a === true && b === true ? true : undefined;
const not = (a: Truth): Truth => a === undefined ? undefined : !a;

function defined(name: string, macros: ReadonlyMap<string,string>, absentUnknown: boolean): Truth {
    const value = macros.get(name);
    if (value === unknownMacro || (value === undefined && absentUnknown)) return;
    return value !== undefined;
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

function parseCondition(source: string, macros: ReadonlyMap<string,string>, absentUnknown: boolean) {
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
            const result = defined(name, macros, absentUnknown);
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
            return (value === undefined && !absentUnknown) || isFunctionMacro(value) ? 0n : undefined;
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
    if (valid && index === input.length) return {value: result === undefined ? undefined : result !== 0n};
}

function evaluate(source: string, macros: ReadonlyMap<string,string>, absentUnknown: boolean): Truth {
    return parseCondition(source, macros, absentUnknown)?.value;
}

export function isPreprocessorExpression(source: string): boolean {
    return parseCondition(source, new Map(), true) !== undefined;
}

interface Frame {
    parent: Truth;
    remaining: Truth;
    macros: Map<string,string>;
    uncertain: Set<string>;
    seenElse: boolean;
}

export interface PreprocessorLine {
    start: number;
    end: number;
    text: string;
    kind?: string;
    argumentStart?: number;
    active: Truth;
    continued: boolean;
}

export type PreprocessorObserver = (line: PreprocessorLine, macros: ReadonlyMap<string, string>) => void;

export async function analyzePreprocessor(source: string, initial: ReadonlyMap<string,string>,
    include?: (specifier: string, offset: number, macros: ReadonlyMap<string,string>, pragmas: boolean,
        computed?: {start: number; end: number}) => Promise<ReadonlyMap<string,string> | undefined>,
    captureOffset?: number,
    onPragma?: (text: string, possible: boolean) => void,
    discoverPragmaIncludes = false, observe?: PreprocessorObserver, trackMacroStates = false) {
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
    let includeFailed = false;
    const macroStates: {start: number; macros: ReadonlyMap<string, string>}[] = [];
    let macroStateChanged = true;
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
        if (trackMacroStates && macroStateChanged && !kind && active === true && code && macroStates.length <= 256) {
            macroStates.push({start, macros: new Map(macros)});
            macroStateChanged = false;
        }
        if (kind === 'pragma' && active !== false) onPragma?.(code, active === undefined);
        const frame = frames.at(-1);
        const previous = active;
        if (observe) {
            const eligible = kind === 'elif' && frame ? and(frame.parent, frame.remaining) : active;
            const position = raw ? logical.indexOf(code) + code.length - argument.length : undefined;
            let physical = position;
            if (physical !== undefined) {
                for (const splice of continuations) if (physical >= splice.index) physical += splice[0].length;
            }
            observe({start, end, text: seen.slice(start, end), kind, argumentStart: physical === undefined ? undefined : start + physical,
                active: eligible, continued: continuations.length > 0}, kind === 'elif' && frame ? frame.macros : macros);
        }
        let control = false;
        if (kind === 'if' || kind === 'ifdef' || kind === 'ifndef') {
            const condition = kind === 'if' ? evaluate(argument, macros, discoverPragmaIncludes) :
                /^[A-Za-z_]\w*$/.test(argument) ? defined(argument, macros, discoverPragmaIncludes) : undefined;
            const chosen = kind === 'ifndef' ? not(condition) : condition;
            frames.push({parent: active, remaining: not(chosen), macros: new Map(macros), uncertain: new Set(), seenElse: false});
            active = and(active, chosen);
            control = true;
        } else if (frame && (kind === 'elif' || kind === 'else')) {
            if (frame.seenElse) complete = false;
            frame.seenElse ||= kind === 'else';
            if (previous === undefined) macros = new Map(frame.macros);
            const condition = kind === 'else' ? true : evaluate(argument, frame.macros, discoverPragmaIncludes);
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
            const literal = literalIncludeSpecifier(argument);
            let specifier = literal;
            let computed: {start: number; end: number} | undefined;
            if (active === true && !literal && argument) {
                specifier = computedIncludeSpecifier(argument, macros);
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
            const result = !includeFailed && active === true && specifier && await include(specifier, seen.indexOf('#', start),
                new Map(macros), kind === 'include_with_pragmas', computed);
            if (result) macros = new Map(result);
            else {
                complete = false;
                // An unresolved include may modify macros used by later paths.
                includeFailed = discoverPragmaIncludes;
            }
        }
        macroStateChanged ||= control || kind === 'define' || kind === 'undef' || kind === 'include' || kind === 'include_with_pragmas';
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
        macroStates: macroStates.length <= 256 ? macroStates : [], complete: complete && !frames.length};
}

/** Report a Unity preprocessor limitation on the physical parameter token. */
export async function unityVariadicMacroIssues(source: string, offset: number) {
    const issues: {start: number; end: number}[] = [];
    await analyzePreprocessor(source, new Map(), undefined, undefined, undefined, true, line => {
        if (line.kind !== 'define' || line.active !== true) return;
        const parameters = /^\s*#\s*define\s+[A-Za-z_]\w*\(([^()]*)\)/.exec(line.text);
        const index = parameters?.[1].indexOf('...') ?? -1;
        if (!parameters || index < 0) return;
        const start = offset + line.start + parameters[0].length - parameters[1].length - 1 + index;
        issues.push({start, end: start + 3});
    });
    return issues;
}
