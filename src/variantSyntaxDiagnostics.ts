import {cleanHlsl} from './hlslSignatures';
import {agreedVariantIssues} from './hlslVariantDiagnostics';
import type {Segment} from './shader';
import {shaderDelimiterIssues, type ShaderDelimiterIssue} from './shaderDelimiterDiagnostics';
import type {VariantAnalysis} from './variantAnalysis';

interface Span {start: number; end: number}

export interface VariantSyntaxCopy {
    segment: Segment;
    inactive: readonly Span[];
    uncertain: readonly Span[];
    delimiterDependsOnExpansion?: () => boolean;
}

export function variantSyntaxCopies(analysis: VariantAnalysis | undefined, file: string, original: string, scope: Segment):
    VariantSyntaxCopy[] | undefined {
    if (!analysis?.complete) return;
    const {sources: allSources, macroNames} = analysis;
    const sources = allSources.filter(source => source.file === file);
    if (sources.some(source => source.originalText !== original)) return;
    function delimiterDependsOnExpansion(segment: Segment) {
        // A physical fragment may rely on a macro or on a delimiter supplied by
        // another include. Reporting a new warning needs complete source syntax.
        const usesMacro = (source: Segment) => [...cleanHlsl(source.text).matchAll(/[A-Za-z_]\w*/g)]
            .some(match => macroNames.has(match[0]));
        return usesMacro(segment) || allSources.some(source => source.segments.some(other =>
            (source.file !== file || other.offset !== segment.offset) &&
            (usesMacro(other) || shaderDelimiterIssues(other.text, false).length > 0)));
    }
    const copies = sources.flatMap(source => source.segments
        .filter(segment => segment.offset === scope.offset)
        .map(segment => ({segment, inactive: source.inactive, uncertain: source.uncertain,
            delimiterDependsOnExpansion: () => delimiterDependsOnExpansion(segment)})));
    if (!copies.length || copies.some(copy => copy.segment.text.length !== scope.text.length)) return;
    return copies;
}

function contains(outer: Span, inner: Span) {
    return outer.start <= inner.start && inner.end <= outer.end;
}

export function inactiveInAllSyntaxCopies(copies: readonly VariantSyntaxCopy[] | undefined, span: Span) {
    return Boolean(copies?.length && span.start < span.end && copies.every(({segment, inactive, uncertain}) =>
        contains({start: segment.offset, end: segment.offset + segment.text.length}, span) &&
        inactive.some(range => contains(range, span)) &&
        !uncertain.some(range => range.start < span.end && span.start < range.end)));
}

export function variantDelimiterIssues(copies: readonly VariantSyntaxCopy[] | undefined): ShaderDelimiterIssue[] | undefined {
    if (!copies?.length || copies.some(({segment, uncertain}) => uncertain.some(range =>
        range.start < segment.offset + segment.text.length && segment.offset < range.end))) return;
    const issues = agreedVariantIssues(copies.map(({segment, inactive}) => ({
        inactive,
        issues: shaderDelimiterIssues(segment.text, false).map(issue => ({
            ...issue, start: issue.start + segment.offset, end: issue.end + segment.offset
        }))
    })), issue => `${issue.start}/${issue.end}/${issue.kind}/${issue.message}`);
    if (issues.length && copies.some(copy => copy.delimiterDependsOnExpansion?.())) return;
    return issues;
}
