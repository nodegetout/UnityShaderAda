import { withoutComments } from './shader';
import { inCommentOrString } from './shaderCompletion';

const kernelDeclaration = /^[ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+([A-Za-z_]\w*)/gm;

// Splicing precedes comment removal. Record each gap to map logical token
// offsets back to the original source, including CRLF and split identifiers.
function spliceSource(source: string) {
    const gaps: {offset: number; length: number}[] = [];
    let removed = 0;
    const text = source.replace(/\\\r?\n/g, (match, index: number) => {
        gaps.push({offset: index - removed, length: match.length});
        removed += match.length;
        return '';
    });
    return {text, gaps};
}

export function computeKernels(source: string): {name: string; offset: number}[] {
    const {text, gaps} = spliceSource(source);
    let removed = 0;
    let gapIndex = 0;
    return [...withoutComments(text).matchAll(kernelDeclaration)].map(match => {
        const name = match[1];
        const offset = match.index + match[0].length - name.length;
        while (gapIndex < gaps.length && gaps[gapIndex].offset <= offset) {
            removed += gaps[gapIndex].length;
            gapIndex++;
        }
        // Keep repeated pragma locations so diagnostics can identify each one.
        return {name, offset: offset + removed};
    });
}

export function isKernelCompletion(source: string, offset: number): boolean {
    const {text} = spliceSource(source.slice(0, offset));
    if (inCommentOrString(text)) return false;
    const prefix = withoutComments(text);
    const line = prefix.slice(prefix.lastIndexOf('\n') + 1);
    return /^[ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+(?:[A-Za-z_]\w*)?$/.test(line);
}
