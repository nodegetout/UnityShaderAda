interface FormatOptions {
    tabSize: number;
    insertSpaces: boolean;
    shaderlab: boolean;
    startLine?: number;
    endLine?: number;
}

interface LexicalState {
    blockComment: boolean;
    quote: string;
    lineComment: boolean;
}

function codeOnLine(line: string, state: LexicalState): string {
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
            state.lineComment = true;
            break;
        } else if (char === '/' && next === '*') {
            state.blockComment = true;
            index++;
            code += ' ';
        } else if (char === '"' || char === "'") {
            state.quote = char;
            code += ' ';
        } else {
            code += char;
        }
    }
    return code.trim();
}

/** Change only leading indentation. Line bounds are zero-based and inclusive. */
export function formatShader(source: string, options: FormatOptions): string {
    const tabSize = Number.isFinite(options.tabSize) ? Math.min(16, Math.max(1, Math.floor(options.tabSize))) : 4;
    const indent = options.insertSpaces ? ' '.repeat(tabSize) : '\t';
    const lines = source.split(/(\r\n|\n|\r)/);
    const state: LexicalState = {blockComment: false, quote: '', lineComment: false};
    const conditions: {base: number; branches: number[]; hasElse: boolean}[] = [];
    let depth = 0;
    let program: {end: string; base: number} | undefined;
    let continuation = false;

    for (let index = 0; index < lines.length; index += 2) {
        const lineNumber = index / 2;
        const line = lines[index];
        const preserve = state.blockComment || Boolean(state.quote) || continuation;
        const code = state.lineComment ? '' : codeOnLine(line, state);
        const continued = continuation;
        continuation = line.endsWith('\\');
        state.lineComment &&= continuation;
        if (continued) continue;

        const directive = /^#[ \t]*([A-Za-z_]\w*)/.exec(code)?.[1];
        const nested = ['if', 'ifdef', 'ifndef'].includes(directive ?? '');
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
        }

        const closesProgram = program && new RegExp('^' + program.end + '\\b').test(code);
        const leadingClosers = /^(?:}\s*)+/.exec(code)?.[0].match(/}/g)?.length ?? 0;
        const ppDepth = conditions.length - Number(Boolean(condition && sibling));
        const lineDepth = Math.max(0, (closesProgram && program ? program.base : depth - leadingClosers) + ppDepth);
        if (!preserve && line.trim() && lineNumber >= (options.startLine ?? 0)
            && lineNumber <= (options.endLine ?? Number.POSITIVE_INFINITY)) {
            lines[index] = indent.repeat(lineDepth) + line.replace(/^[ \t]+/, '');
        }

        if (nested) conditions.push({base: depth, branches: [], hasElse: false});
        if (closesCondition && condition && condition.branches.every(value => value === condition.branches[0])) {
            depth = condition.branches[0];
        }
        if (directive) continue;
        const tokens = options.shaderlab ? /[{}]|\b(?:CGPROGRAM|CGINCLUDE|HLSLPROGRAM|HLSLINCLUDE|ENDCG|ENDHLSL)\b/g : /[{}]/g;
        for (const [token] of code.matchAll(tokens)) {
            if (token === '{') depth++;
            else if (token === '}') depth = Math.max(0, depth - 1);
            else if (token === program?.end) {
                depth = program.base;
                program = undefined;
            } else if (!program && token !== 'ENDCG' && token !== 'ENDHLSL') {
                program = {end: token.startsWith('CG') ? 'ENDCG' : 'ENDHLSL', base: depth};
                depth++;
            }
        }
    }
    return lines.join('');
}
