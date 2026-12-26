import {hlslLocalDiagnostics} from './hlslUnusedLocals';
import type {Segment} from './shader';
import type {VariantAnalysis} from './variantAnalysis';

type LocalDiagnostics = ReturnType<typeof hlslLocalDiagnostics>;
type Issue = LocalDiagnostics['locals'][number] | LocalDiagnostics['assignments'][number];

function key(issue: Issue) {
    return `${'kind' in issue ? issue.kind : 'local'}/${issue.name}/${issue.start}/${issue.end}`;
}

/** Project evaluated hints back to source offsets, keeping edits only from the static proof. */
export function hlslVariantDiagnostics(variant: VariantAnalysis, file: string, original: string, scope: Segment,
    invariant: LocalDiagnostics): LocalDiagnostics | undefined {
    if (!variant.complete) return;
    const sources = variant.sources.filter(source => source.file === file);
    if (sources.some(source => source.originalText !== original)) return;
    const contexts = sources.flatMap(source => source.segments.filter(segment =>
        segment.offset === scope.offset && segment.text.length === scope.text.length).map(segment => ({
        inactive: source.inactive,
        diagnostics: hlslLocalDiagnostics(segment, variant.macroNames, source.uncertain)
    })));

    function agreed<T extends Issue>(select: (diagnostics: LocalDiagnostics) => readonly T[]) {
        const safe = new Map(select(invariant).map(issue => [key(issue), issue.removal]));
        const seen = new Set<string>();
        const result: T[] = [];
        const candidates = contexts.flatMap(context => select(context.diagnostics));
        for (const candidate of candidates) {
            const id = key(candidate);
            if (seen.has(id)) continue;
            seen.add(id);
            const relevant = contexts.filter(context => !context.inactive.some(range =>
                range.start <= candidate.start && candidate.end <= range.end));
            if (!relevant.length || !relevant.every(context => select(context.diagnostics).some(issue => key(issue) === id))) continue;
            const removal = safe.get(id);
            const projected = {...candidate};
            if (removal) projected.removal = removal;
            else delete projected.removal;
            result.push(projected);
        }
        return result.sort((left, right) => left.start - right.start);
    }
    return {locals: agreed(diagnostics => diagnostics.locals), assignments: agreed(diagnostics => diagnostics.assignments)};
}
