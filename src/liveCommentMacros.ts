import {isPreprocessorExpression} from './preprocessor';
import {literalIncludeSpecifier} from './preprocessorMacros';
import type {Segment} from './shader';
import {isCompilerVariantMacro} from './variantEnvironment';

function directive(text: string) {
    const body = text.trim();
    const entries: [string, string][] = [];
    const entry = /[ \t]*([A-Za-z_]\w*)[ \t]*(?::[ \t]*("(?:\\.|[^"\\])*"|[^;"\\]+))?[ \t]*(?:;|$)/gy;
    let end = 0;
    for (const match of body.matchAll(entry)) {
        const [, name, raw] = match;
        const value = raw === undefined ? '1' : raw.trim();
        if (!value || !(literalIncludeSpecifier(value) || isPreprocessorExpression(value))) return;
        if (!name.startsWith('__') && !isCompilerVariantMacro(name)) entries.push([name, value]);
        end = match.index + match[0].length;
    }
    if (end === body.length) return entries;
}

/** Read editor-only macro seeds in the same order Unity reads shared and active blocks. */
export function liveCommentMacros(segments: readonly Segment[]) {
    const macros = new Map<string, string>();
    const [program, ...shared] = segments;
    if (!program) return macros;
    for (const {text} of [...shared.sort((a, b) => a.offset - b.offset), program]) {
        if (!text.includes('//!')) continue;
        const trivia = /"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"?|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'?|\/\*(?:[\s\S]*?)(?:\*\/|$)|\/\/(?:\\(?:\r\n|\r|\n)|[^\r\n])*/g;
        for (const {0: comment, index} of text.matchAll(trivia)) {
            if (!comment.startsWith('//!') || /[\r\n]/.test(comment)) continue;
            const previousLine = Math.max(text.lastIndexOf('\r', index - 1), text.lastIndexOf('\n', index - 1));
            if (index !== 0 && !/^[ \t]*$/.test(text.slice(previousLine + 1, index))) continue;
            const eolStart = text[previousLine] === '\n' && text[previousLine - 1] === '\r' ? previousLine - 1 : previousLine;
            if (eolStart > 0 && text[eolStart - 1] === '\\') continue;
            for (const [name, value] of directive(comment.slice(3)) ?? []) macros.set(name, value);
        }
    }
    return macros;
}
