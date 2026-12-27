export type ShaderBraceStyle = 'preserve' | 'allman' | 'attach';
export type ShaderPreprocessorStyle = 'hierarchy' | 'followCode' | 'flushLeft' | 'preservePreprocessor';

export interface FormatOptions {
    tabSize: number;
    insertSpaces: boolean;
    shaderlab: boolean;
    startLine?: number;
    endLine?: number;
    indentCbuffer?: boolean;
    indentIncludeGuard?: boolean;
    includeFile?: boolean;
    preprocessorStyle?: ShaderPreprocessorStyle;
    braceStyle?: ShaderBraceStyle;
    spaceAroundAssignment?: boolean;
    trimTrailingWhitespace?: boolean;
    insertFinalNewline?: boolean;
    newline?: '\n' | '\r\n';
}

interface LexicalState {
    blockComment: boolean;
    quote: string;
    lineComment: boolean;
    hasComment?: boolean;
    lastOpeningBrace?: number;
}

function codeOnLine(line: string, state: LexicalState, keepQuoteToken: boolean): string {
    let code = '';
    for (let index = 0; index < line.length; index++) {
        const char = line[index];
        const next = line[index + 1];
        if (state.blockComment) {
            if (char === '*' && next === '/') {
                state.blockComment = false;
                index++;
            }
        } else if (state.quote) {
            if (char === '\\') index++;
            else if (char === state.quote) state.quote = '';
        } else if (char === '/' && next === '/') {
            state.hasComment = true;
            state.lineComment = true;
            break;
        } else if (char === '/' && next === '*') {
            state.hasComment = true;
            state.blockComment = true;
            index++;
            code += ' ';
        } else if (char === '"' || char === "'") {
            state.quote = char;
            code += keepQuoteToken ? '@' : ' ';
        } else {
            if (char === '{') state.lastOpeningBrace = index;
            code += char;
        }
    }
    return code.trim();
}

const shaderLabTokens = /[{}]|\b(?:CGPROGRAM|CGINCLUDE|HLSLPROGRAM|HLSLINCLUDE|ENDCG|ENDHLSL)\b/g;
const programStart = /^(?:CG|HLSL)(?:PROGRAM|INCLUDE)$/;
const directiveName = /^#[ \t]*([A-Za-z_]\w*)/;
const ifDirectives = new Set(['if', 'ifdef', 'ifndef']);
const cbufferStart = /^CBUFFER_START[ \t]*\([ \t]*[A-Za-z_]\w*[ \t]*\)$/;

function* shaderLines(lines: readonly string[], keepQuoteToken = false) {
    const state: LexicalState = {blockComment: false, quote: '', lineComment: false};
    let continuation = false;
    for (let index = 0; index < lines.length; index += 2) {
        const line = lines[index];
        const preserve = state.blockComment || Boolean(state.quote) || continuation;
        const continued = continuation;
        state.lastOpeningBrace = undefined;
        state.hasComment = false;
        const code = state.lineComment ? '' : codeOnLine(line, state, keepQuoteToken);
        continuation = /\\[ \t]*$/.test(line);
        const lineComment = state.lineComment;
        state.lineComment &&= continuation;
        yield {index, line, code, preserve, continued, continuation, openingBrace: state.lastOpeningBrace,
            hasComment: state.hasComment, lineComment, openQuote: Boolean(state.quote)};
    }
}

function includeGuardOpening(lines: readonly string[]) {
    const rows = [...shaderLines(lines, true)].filter(({code, continued}) => code && !continued);
    const [opening, definition] = rows;
    if (!opening || !definition || opening.continuation || definition.continuation) return;
    const initial = /^#[ \t]*ifndef[ \t]+([A-Za-z_]\w*)$/.exec(opening.code);
    const defined = /^#[ \t]*define[ \t]+([A-Za-z_]\w*)(?:[ \t]+.*)?$/.exec(definition.code);
    if (!initial || initial[1] !== defined?.[1]) return;

    let depth = 1;
    for (const row of rows.slice(2)) {
        const match = directiveName.exec(row.code);
        if (!match) {
            if (row.code.startsWith('#')) return;
            continue;
        }
        const directive = match[1];
        if (ifDirectives.has(directive)) depth++;
        if (depth === 1 && (directive === 'else' || directive === 'elif')) return;
        if (directive === 'undef' && /^\w+/.exec(row.code.slice(match[0].length).trim())?.[0] === initial[1]) return;
        if (directive === 'endif' && --depth === 0) {
            return row === rows.at(-1) && !row.continuation && /^#[ \t]*endif$/.test(row.code) ? opening.index : undefined;
        }
    }
}

function cbufferIndentation(lines: readonly string[], shaderlab: boolean): Set<number> {
    const interiors = new Set<number>();
    const starts: {index: number; conditional: number; brace: number; invalid: boolean}[] = [];
    let programEnd: string | undefined;
    let conditional = 0;
    let brace = 0;
    for (const {index, code, preserve, continued, continuation} of shaderLines(lines, true)) {
        if (continued || continuation) continue;
        const directive = directiveName.exec(code)?.[1];
        if (directive) {
            if (ifDirectives.has(directive)) conditional++;
            else if (directive === 'elif' || directive === 'else' || directive === 'endif') {
                while (starts.length && starts[starts.length - 1].conditional >= conditional) starts.pop();
                if (directive === 'endif') conditional = Math.max(0, conditional - 1);
            }
            continue;
        }
        if ((!shaderlab || programEnd) && !preserve) {
            if (cbufferStart.test(code)) {
                if (starts.length) starts[starts.length - 1].invalid = true;
                starts.push({index, conditional, brace, invalid: starts.length > 0});
            } else if (code === 'CBUFFER_END') {
                const start = starts.at(-1);
                if (start && start.conditional === conditional) {
                    starts.pop();
                    if (!start.invalid && start.brace === brace) {
                        for (let inside = start.index + 2; inside < index; inside += 2) interiors.add(inside);
                    }
                } else if (start) {
                    start.invalid = true;
                }
            }
        }
        for (const [token] of code.matchAll(shaderlab ? shaderLabTokens : /[{}]/g)) {
            if (token === '{') brace++;
            else if (token === '}') {
                brace = Math.max(0, brace - 1);
                while (starts.length && starts[starts.length - 1].brace > brace) starts.pop();
            } else if (token === programEnd) {
                programEnd = undefined;
                starts.length = 0;
                brace = 0;
            } else if (!programEnd && programStart.test(token)) {
                programEnd = token.startsWith('CG') ? 'ENDCG' : 'ENDHLSL';
                starts.length = 0;
                brace = 0;
            }
        }
    }
    return interiors;
}

function splitAllmanBraces(lines: readonly string[], startLine: number, endLine: number): string[] {
    const formatted: string[] = [];
    for (const {index, line, code, preserve, continuation, openingBrace} of shaderLines(lines, true)) {
        const lineNumber = index / 2;
        const newline = lines[index + 1];
        if (lineNumber >= startLine && lineNumber <= endLine && !preserve && !continuation &&
            !directiveName.test(code) && openingBrace !== undefined && code.endsWith('{') && code !== '{') {
            const prefix = line.slice(0, openingBrace).replace(/[ \t]+$/, '');
            formatted.push(prefix, newline ?? lines[index - 1] ?? '\n', line.slice(openingBrace));
        } else {
            formatted.push(line);
        }
        if (newline !== undefined) formatted.push(newline);
    }
    return formatted;
}

const attachableHeader = /^(?:Shader[ \t]+@|SubShader|Pass|GrabPass|Properties|Tags|Stencil|else|do|(?:namespace|struct|class|interface|cbuffer|tbuffer)[ \t]+[A-Za-z_]\w*|(?:else[ \t]+)?(?:if|for|while|switch)[ \t]*\(.*\)|[\w:<> ,\t]+[ \t]+\w+[ \t]*\([^{}]*\)(?:[ \t]*:[ \t]*\w+)?)$/;

function attachBraces(lines: readonly string[], startLine: number, endLine: number): string[] {
    const formatted: string[] = [];
    let previousHeader = false;
    for (const row of shaderLines(lines, true)) {
        const {index, line, code, preserve, continuation} = row;
        const lineNumber = index / 2;
        if (lineNumber > startLine && lineNumber <= endLine && !preserve && !continuation && code === '{' && previousHeader) {
            formatted.pop();
            formatted[formatted.length - 1] = formatted.at(-1)!.replace(/[ \t]+$/, '') + ' ' + line.trimStart();
        } else {
            formatted.push(line);
        }
        if (lines[index + 1] !== undefined) formatted.push(lines[index + 1]);
        previousHeader = !preserve && !continuation && !row.lineComment && attachableHeader.test(code);
    }
    return formatted;
}

const assignmentOperator = /^(?:=|[-+*/%&|^]=|<<=|>>=)$/;
// Recognize combined tokens before inspecting '='. Retain comments and literals as opaque tokens.
const spacingTokens = /\/\/.*|\/\*.*?(?:\*\/|$)|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|<<=|>>=|==|<=|>=|!=|[-+*/%&|^]=|[A-Za-z_]\w*|[^\s]/g;

function spaceAssignments(line: string, initialDepth: number): string {
    const tokens = [...line.matchAll(spacingTokens)];
    let depth = initialDepth;
    let last = 0;
    let result = '';
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        if (token[0] === '(' || token[0] === '[') depth++;
        if (token[0] === ')' || token[0] === ']') depth = Math.max(0, depth - 1);
        if (depth || !assignmentOperator.test(token[0]) || !tokens[index - 1] || !tokens[index + 1]) continue;
        const previous = tokens[index - 1];
        const next = tokens[index + 1];
        if (previous.index < last || previous[0].startsWith('/*') || next[0].startsWith('/')) continue;
        const start = previous.index + previous[0].length;
        result += line.slice(last, start) + ' ' + token[0] + ' ';
        last = next.index;
    }
    return result + line.slice(last);
}

/** Format indentation and optionally opening braces. Line bounds are zero-based and inclusive in the input. */
export function formatShader(source: string, options: FormatOptions): string {
    const tabSize = Number.isFinite(options.tabSize) ? Math.min(16, Math.max(1, Math.floor(options.tabSize))) : 4;
    const indent = options.insertSpaces ? ' '.repeat(tabSize) : '\t';
    const preprocessorStyle = options.preprocessorStyle ?? 'hierarchy';
    const originalLines = source.split(/(\r\n|\n|\r)/);
    const startLine = options.startLine ?? 0;
    const endLine = options.endLine ?? Number.POSITIVE_INFINITY;
    const lines = options.braceStyle === 'allman' ? splitAllmanBraces(originalLines, startLine, endLine) :
        options.braceStyle === 'attach' ? attachBraces(originalLines, startLine, endLine) : originalLines;
    const addedLines = (lines.length - originalLines.length) / 2;
    const cbufferLines = options.indentCbuffer ? cbufferIndentation(lines, options.shaderlab) : undefined;
    const guardOpening = preprocessorStyle === 'hierarchy' && options.includeFile && !options.shaderlab
        && options.indentIncludeGuard === false ? includeGuardOpening(lines) : undefined;
    const conditions: {base: number; expressionBase: number; branches: number[]; hasElse: boolean; includeGuard: boolean}[] = [];
    let depth = 0;
    let expressionDepth = 0;
    let program: {end: string; base: number} | undefined;
    for (const {index, line, code, preserve, continued, continuation, hasComment, openQuote} of shaderLines(lines)) {
        const lineNumber = index / 2;
        if (continued) continue;

        const directive = directiveName.exec(code)?.[1];
        const nested = directive !== undefined && ifDirectives.has(directive);
        const sibling = directive === 'elif' || directive === 'else';
        const closesCondition = directive === 'endif';
        const condition = conditions.at(-1);
        if (condition && (sibling || closesCondition)) {
            condition.branches.push(depth);
            if (closesCondition) {
                if (!condition.hasElse) condition.branches.push(condition.base);
                conditions.pop();
            } else if (directive === 'else') {
                condition.hasElse = true;
            }
            depth = condition.base;
            expressionDepth = condition.expressionBase;
        }

        const closesProgram = program && new RegExp('^' + program.end + '\\b').test(code);
        const leadingClosers = /^(?:}\s*)+/.exec(code)?.[0].match(/}/g)?.length ?? 0;
        const ppDepth = preprocessorStyle === 'hierarchy'
            ? conditions.length - Number(Boolean(condition && sibling)) - Number(conditions[0]?.includeGuard === true)
            : 0;
        const cbufferDepth = !directive && cbufferLines?.has(index) ? 1 : 0;
        const lineDepth = Math.max(0, (closesProgram && program ? program.base : depth - leadingClosers) + ppDepth + cbufferDepth);
        const preserveDirective = directive && preprocessorStyle === 'preservePreprocessor';
        const leftmostDirective = directive && preprocessorStyle === 'flushLeft';
        if (!preserve && lineNumber >= startLine && lineNumber <= endLine + addedLines) {
            let result = line;
            if (!preserveDirective && line.trim()) result = indent.repeat(leftmostDirective ? 0 : lineDepth) + line.replace(/^[ \t]+/, '');
            if (!directive && !continuation && !openQuote) {
                if (options.spaceAroundAssignment && (!options.shaderlab || program)) result = spaceAssignments(result, expressionDepth);
                if (options.trimTrailingWhitespace && !hasComment) result = result.replace(/[ \t]+$/, '');
            }
            lines[index] = result;
        }

        if (nested) conditions.push({base: depth, expressionBase: expressionDepth, branches: [], hasElse: false, includeGuard: index === guardOpening});
        if (closesCondition && condition && condition.branches.every(value => value === condition.branches[0])) {
            depth = condition.branches[0];
        }
        if (directive) continue;
        if (options.spaceAroundAssignment && (!options.shaderlab || program) && !continuation) {
            for (const [token] of code.matchAll(/[()[\]]/g)) {
                expressionDepth = Math.max(0, expressionDepth + ('(['.includes(token) ? 1 : -1));
            }
        }
        const tokens = options.shaderlab ? shaderLabTokens : /[{}]/g;
        for (const [token] of code.matchAll(tokens)) {
            if (token === '{') depth++;
            else if (token === '}') depth = Math.max(0, depth - 1);
            else if (token === program?.end) {
                depth = program.base;
                program = undefined;
                expressionDepth = 0;
            } else if (!program && token !== 'ENDCG' && token !== 'ENDHLSL') {
                program = {end: token.startsWith('CG') ? 'ENDCG' : 'ENDHLSL', base: depth};
                depth++;
            }
        }
    }
    const formatted = lines.join('');
    if (startLine !== 0 || Number.isFinite(endLine) || !formatted || options.insertFinalNewline === undefined) return formatted;
    const ending = /(?:\r\n|\n|\r)+$/;
    const content = formatted.replace(ending, '');
    if (/\\[ \t]*$/.test(content)) return formatted;
    if (!options.insertFinalNewline) return content;
    return ending.test(formatted) ? formatted : formatted + (options.newline ?? '\n');
}
