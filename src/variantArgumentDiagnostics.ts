import {hlslArgumentIssues} from './hlslBuiltinDiagnostics';
import {cleanHlsl} from './hlslSignatures';
import type {Segment} from './shader';
import type {VariantAnalysis} from './variantAnalysis';
import {variantSyntaxCopies} from './variantSyntaxDiagnostics';

interface Span {start: number; end: number}

export interface VariantArgumentContext {
    inactive: readonly Span[];
    issues: ReturnType<typeof hlslArgumentIssues>;
}

function macroUse(segment: Segment, macros: ReadonlySet<string>) {
    let depth = 0;
    let start = 0;
    let used = false;
    let global = false;
    const statements: Span[] = [];
    const code = cleanHlsl(segment.text);
    for (const token of code.matchAll(/[A-Za-z_]\w*|[;{}]/g)) {
        const name = token[0];
        if (macros.has(name)) {
            used = true;
            if (!depth) global = true;
        } else if (name === ';' || name === '{' || name === '}') {
            const end = token.index + 1;
            if (used) statements.push({start: segment.offset + start, end: segment.offset + end});
            start = end;
            used = false;
            if (name === '{') depth++;
            if (name === '}') depth = Math.max(0, depth - 1);
        }
    }
    if (used) statements.push({start: segment.offset + start, end: segment.offset + code.length});
    return {global, statements};
}

export function variantArgumentContexts(analysis: VariantAnalysis | undefined, file: string, original: string,
    scope: Segment): VariantArgumentContext[] | undefined {
    if (!analysis?.complete) return;
    const copies = variantSyntaxCopies(analysis, file, original, scope);
    if (!copies) return;
    const visible = analysis.sources.flatMap(source => source.segments);
    const expansions = new Map(visible.map(segment => [segment, macroUse(segment, analysis.macroNames)]));
    const mayGenerateOverloads = [...expansions.values()].some(use => use.global);
    return copies.map(({segment, inactive, uncertain}) => {
        const sensitive = [...uncertain, ...expansions.get(segment)!.statements];
        const issues = mayGenerateOverloads ? [] : hlslArgumentIssues(
            [segment, ...visible.filter(other => other !== segment)],
            call => !analysis.macroNames.has(call.name) && !sensitive.some(range =>
                range.start < segment.offset + call.callEnd && segment.offset + call.start < range.end)
        );
        return {inactive, issues};
    });
}
