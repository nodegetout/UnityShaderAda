import {hlslLocalDiagnostics} from './hlslUnusedLocals';
import type {Segment} from './shader';
import type {VariantAnalysis} from './variantAnalysis';

type LocalDiagnostics = ReturnType<typeof hlslLocalDiagnostics>;
type Issue = LocalDiagnostics['locals'][number] | LocalDiagnostics['assignments'][number];
interface Span { start: number; end: number }

function key(issue: Issue) {
    return `${'kind' in issue ? issue.kind : 'local'}/${issue.name}/${issue.start}/${issue.end}`;
}

/** A physical include can be evaluated more than once in one pass. */
export function agreedVariantIssues<T extends Span>(contexts: readonly {inactive: readonly Span[]; issues: readonly T[]}[],
    identity: (issue: T) => string) {
    const indexed = contexts.map(context => ({inactive: context.inactive,
        issues: new Map(context.issues.map(issue => [identity(issue), issue]))}));
    const candidates = new Map(indexed.flatMap(context => [...context.issues]));
    const result: T[] = [];
    for (const [id, candidate] of candidates) {
        const relevant = indexed.filter(context => !context.inactive.some(range =>
            range.start <= candidate.start && candidate.end <= range.end));
        if (relevant.length && relevant.every(context => context.issues.has(id))) result.push(candidate);
    }
    return result.sort((left, right) => left.start - right.start);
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
        const candidates = agreedVariantIssues(contexts.map(context => ({inactive: context.inactive,
            issues: select(context.diagnostics)})), key);
        return candidates.map(candidate => {
            const removal = safe.get(key(candidate));
            const projected = {...candidate};
            if (removal) projected.removal = removal;
            else delete projected.removal;
            return projected;
        });
    }
    return {locals: agreed(diagnostics => diagnostics.locals), assignments: agreed(diagnostics => diagnostics.assignments)};
}
