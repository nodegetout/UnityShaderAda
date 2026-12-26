import { withoutComments } from './shader';
import { inCommentOrString } from './shaderCompletion';

const kernelDirective = /^([ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+)([A-Za-z_]\w*)([^\r\n]*)|^[ \t]*#[ \t]*(if|ifdef|ifndef|elif|else|endif)\b[^\r\n]*/gm;
const kernelMacro = /^([A-Za-z_]\w*)(?:=(.*))?$/;
const macroAtom = /^(?:[A-Za-z_]\w*|[+-]?(?:(?:0[xX][0-9a-fA-F]+|\d+)(?:[uU](?:ll|LL|[lL])?|(?:ll|LL|[lL])[uU]?)?|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFhH]?))$/;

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

function* scanKernelPragmas(source: string) {
    const {text, gaps} = spliceSource(source);
    let removed = 0;
    let gapIndex = 0;
    let conditionalDepth = 0;
    let malformedConditionals = false;
    for (const match of withoutComments(text).matchAll(kernelDirective)) {
        const [, prefix, name, tail, condition] = match;
        if (!name) {
            if (condition === 'if' || condition === 'ifdef' || condition === 'ifndef') conditionalDepth++;
            else if (!conditionalDepth) malformedConditionals = true;
            else if (condition === 'endif') conditionalDepth--;
            continue;
        }
        const nameOffset = match.index + prefix.length;
        while (gapIndex < gaps.length && gaps[gapIndex].offset <= nameOffset) {
            removed += gaps[gapIndex].length;
            gapIndex++;
        }
        yield {
            name, offset: nameOffset + removed, tail,
            conditional: conditionalDepth !== 0 || malformedConditionals,
            rawTail: text.slice(nameOffset + name.length, match.index + match[0].length),
        };
    }
}

export function computeKernels(source: string): {name: string; offset: number}[] {
    // Keep repeated and malformed pragma locations for the existing diagnostics.
    return Array.from(scanKernelPragmas(source), ({name, offset}) => ({name, offset}));
}

export interface ComputeKernelContext {
    name: string;
    offset: number;
    macros: Map<string, string>;
}

function parseKernelMacros(tail: string, rawTail: string): Map<string, string> | undefined {
    if (tail && !/^[ \t]/.test(tail)) return;
    // Unity documents a compiler error for trailing // comments on kernel pragmas.
    if (rawTail.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').includes('//')) return;
    const macros = new Map<string, string>();
    for (const token of tail.trim().split(/[ \t]+/).filter(Boolean)) {
        const macro = kernelMacro.exec(token);
        if (!macro) return;
        const [, name, value = '1'] = macro;
        if (!macroAtom.test(value) || macros.has(name)) return;
        macros.set(name, value);
    }
    return macros;
}

/** Only names with one unconditional, fully parsed pragma can select a context. */
export function computeKernelContexts(source: string): ComputeKernelContext[] {
    const candidates = new Map<string, ComputeKernelContext | undefined>();
    for (const {name, offset, tail, rawTail, conditional} of scanKernelPragmas(source)) {
        const macros = !conditional && !candidates.has(name) ? parseKernelMacros(tail, rawTail) : undefined;
        candidates.set(name, macros ? {name, offset, macros} : undefined);
    }
    return [...candidates.values()].filter((context): context is ComputeKernelContext => context !== undefined);
}

export function isKernelCompletion(source: string, offset: number): boolean {
    const {text} = spliceSource(source.slice(0, offset));
    if (inCommentOrString(text)) return false;
    const prefix = withoutComments(text);
    const line = prefix.slice(prefix.lastIndexOf('\n') + 1);
    return /^[ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+(?:[A-Za-z_]\w*)?$/.test(line);
}
