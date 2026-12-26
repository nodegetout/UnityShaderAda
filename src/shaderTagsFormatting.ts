import {regions, withoutComments, type Region} from './shader';

export interface ShaderTagsLineSelection {
    /** Zero-based inclusive physical line numbers. */
    startLine: number;
    endLine: number;
}

export interface ShaderTagsFormattingEdit {
    /** Half-open UTF-16 source offsets. */
    start: number;
    end: number;
    text: string;
}

const lineBreak = /\r\n|\r|\n/;
const lexical = /"(?:\\[^\r\n]|[^"\\\r\n])*"|\/\*(?:[\s\S]*?)(?:\*\/|$)|\/\/(?:\\(?:\r\n|\r|\n)|[^\r\n])*|^[ \t]*#(?:\\(?:\r\n|\r|\n)|[^\r\n])*/gm;
const tagsTokens = /[ \t\r\n]+|"(?:\\[^\r\n]|[^"\\\r\n])*"|[={}]|[^]/g;

function lineStarts(source: string): number[] {
    return [0, ...Array.from(source.matchAll(/\r\n|\r|\n/g), match => match.index + match[0].length)];
}

function lineAt(starts: readonly number[], offset: number): number {
    let low = 0;
    let high = starts.length;
    while (low + 1 < high) {
        const middle = (low + high) >>> 1;
        if (starts[middle] <= offset) low = middle;
        else high = middle;
    }
    return low;
}

function hasShaderTagsParent(region: Region, structure: string): boolean {
    const parent = region.parent;
    if (!parent || parent.end <= region.end) return false;
    // The shared region scanner represents a GrabPass as an unnamed brace block.
    let beforeBrace = parent.start;
    while (beforeBrace > 0 && /\s/.test(structure[beforeBrace - 1])) beforeBrace--;
    const grabPass = parent.name === '' && beforeBrace >= 'GrabPass'.length &&
        /(?:^|[^\w])GrabPass$/.test(structure.slice(Math.max(0, beforeBrace - 'GrabPass'.length - 1), beforeBrace));
    const subShader = parent.name === 'Pass' || grabPass ? parent.parent : parent;
    const shader = subShader?.parent;
    return subShader?.name === 'SubShader' && subShader.end >= parent.end && !!shader &&
        shader.name === 'Shader' && shader.end > subShader.end && !shader.parent;
}

function collapseTags(block: string): string | undefined {
    if (!lineBreak.test(block)) return;
    const tokens = block.slice('Tags'.length).match(tagsTokens)?.filter(token => !/^[ \t\r\n]+$/.test(token));
    if (!tokens || tokens[0] !== '{' || tokens.at(-1) !== '}' || tokens.length < 5 || (tokens.length - 2) % 3 !== 0) return;
    const pairs: string[] = [];
    for (let index = 1; index < tokens.length - 1; index += 3) {
        const [key, equals, value] = tokens.slice(index, index + 3);
        if (key.length < 2 || !key.startsWith('"') || equals !== '=' || value.length < 2 || !value.startsWith('"')) return;
        pairs.push(`${key} = ${value}`);
    }
    return `Tags { ${pairs.join(' ')} }`;
}

/** Collapse complete, simple ShaderLab Tags blocks while preserving surrounding text. */
export function shaderTagsFormattingEdits(
    source: string,
    selection?: ShaderTagsLineSelection,
): ShaderTagsFormattingEdit[] {
    if (selection && (!Number.isInteger(selection.startLine) || !Number.isInteger(selection.endLine) ||
        selection.startLine < 0 || selection.startLine > selection.endLine)) return [];

    // Ignore directives and continued line comments when discovering structural regions.
    // The original block is always parsed separately, so edits cannot consume those tokens.
    const structure = withoutComments(source.replace(lexical, token => token.startsWith('//') || /^[ \t]*#/.test(token)
        ? token.replace(/[^\r\n]/g, ' ')
        : token));
    const starts = selection ? lineStarts(source) : undefined;
    const edits: ShaderTagsFormattingEdit[] = [];
    for (const block of regions(structure)) {
        if (block.name !== 'Tags' || !hasShaderTagsParent(block, structure)) continue;
        if (selection && starts && (lineAt(starts, block.start) < selection.startLine ||
            lineAt(starts, block.end - 1) > selection.endLine)) continue;
        const text = collapseTags(source.slice(block.start, block.end));
        if (text !== undefined) edits.push({start: block.start, end: block.end, text});
    }
    return edits;
}
