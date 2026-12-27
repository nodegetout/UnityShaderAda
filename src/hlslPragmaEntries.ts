export type HlslEntryStage = 'vertex' | 'fragment' | 'geometry' | 'hull' | 'domain' | 'surface' | 'kernel';
type SurfaceModifier = 'vertex' | 'finalcolor' | 'finalgbuffer' | 'tessellate';

export interface HlslPragmaEntry {
    name: string;
    start: number;
    end: number;
    stage: HlslEntryStage;
    modifier?: SurfaceModifier;
}

const pragma = '^[ \\t]*#[ \\t]*pragma[ \\t]+';
const graphicsStages = 'vertex|fragment|geometry|hull|domain|surface';
const surfaceModifiers = 'vertex|finalcolor|finalgbuffer|tessellate';
const identifier = '[A-Za-z_]\\w*';
const entry = new RegExp(pragma + `(${graphicsStages}|kernel)[ \\t]+(${identifier})(?=[ \\t]|$)`, 'd');
const surfacePrefix = new RegExp(pragma + `surface[ \\t]+${identifier}[ \\t]+${identifier}(?=[ \\t]|$)`);
const surfaceOption = new RegExp(`[ \\t]+(${surfaceModifiers}):(${identifier})(?=[ \\t]|$)`, 'gd');
const entryCompletion = new RegExp(pragma + `(?:${graphicsStages})[ \\t]+(?:${identifier})?$`);
const surfaceCompletion = new RegExp(`[ \\t]+(?:${surfaceModifiers}):(?:${identifier})?$`);

function logicalPragma(text: string) {
    return text.replace(/\\(?:\r\n|\r|\n)/g, splice => ' '.repeat(splice.length));
}

export function hlslPragmaEntries(text: string, offset: number): HlslPragmaEntry[] {
    const line = logicalPragma(text);
    const first = entry.exec(line);
    if (!first?.indices) return [];
    const [start, end] = first.indices[2];
    const stage = first[1] as HlslEntryStage;
    const entries: HlslPragmaEntry[] = [{name: first[2], start: offset + start, end: offset + end, stage}];
    const prefix = stage === 'surface' && surfacePrefix.exec(line);
    if (prefix) {
        for (const option of line.slice(prefix[0].length).matchAll(surfaceOption)) {
            const [start, end] = option.indices![2];
            const base = offset + prefix[0].length;
            entries.push({name: option[2], start: base + start, end: base + end,
                stage, modifier: option[1] as SurfaceModifier});
        }
    }
    return entries;
}

export function hlslLogicalLinePrefix(source: string, offset: number) {
    let start = source.lastIndexOf('\n', offset - 1) + 1;
    while (start > 0) {
        const previousEnd = source[start - 2] === '\r' ? start - 3 : start - 2;
        if (source[previousEnd] !== '\\') break;
        start = source.lastIndexOf('\n', previousEnd - 1) + 1;
    }
    return logicalPragma(source.slice(start, offset));
}

export function isShaderEntryCompletion(line: string) {
    const prefix = surfacePrefix.exec(line);
    return entryCompletion.test(line) || Boolean(prefix && surfaceCompletion.test(line.slice(prefix[0].length)));
}
