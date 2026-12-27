import {scanHlslDirectives, scanHlslFunctionBindings} from './hlslFunctionBindings';
import {parseHlslParameter} from './hlslParameterSyntax';
import {hlslSignatureArguments} from './hlslSignatureArgument';
import {bestHlslOverloads} from './hlslOverloadResolution';
import {activeHlslCallSite, type HlslSignature} from './hlslSignatures';
import type {Segment} from './shader';

export function hlslActiveSignature(signatures: readonly HlslSignature[], segment: Segment, offset: number,
    macros: ReadonlySet<string> = new Set(), call = activeHlslCallSite(segment.text, offset - segment.offset)) {
    if (!call) return 0;
    const fallback = Math.max(0, signatures.findIndex(signature => signature.parameters.length > call.argument));
    if (signatures.length < 2 || call.qualified || macros.has(call.name)) return fallback;

    const start = segment.offset + call.start;
    const complete = scanHlslFunctionBindings(segment).calls.find(item => item.start === start);
    if (complete?.conditional || !complete && scanHlslDirectives(segment).ranges.some(range => range.start <= start && start < range.end))
        return fallback;
    const arguments_ = complete?.arguments ?? call.arguments.map(item => ({start: segment.offset + item.start, end: segment.offset + item.end}));
    const count = complete ? arguments_.length : Math.max(arguments_.length, call.argument + 1);
    const candidates = signatures.flatMap((signature, index) => {
        if (signature.parameters.length < count) return [];
        const parameters = signature.parameters.map(([start, end]) => parseHlslParameter(signature.label.slice(start, end), start));
        if (complete && parameters.slice(count).some(parameter => parameter && !parameter.hasDefault)) return [];
        return [{index, parameters}];
    });
    if (candidates.length === 1) return candidates[0].index;
    if (candidates.length < 2 || !arguments_.length) return fallback;

    // Temporarily close the prefix so local lookup can still see the enclosing function while typing.
    const typedSegment = complete ? segment : {...segment, text: segment.text.slice(0, offset - segment.offset) + call.closing};
    const types = arguments_.map(hlslSignatureArguments(typedSegment, macros).exact);
    if (!types.some(Boolean) || complete && types.some(type => type === undefined)) return fallback;
    const parsed = candidates.flatMap(candidate => candidate.parameters.every(parameter => parameter !== undefined) ?
        [{index: candidate.index, parameters: candidate.parameters}] : []);
    if (parsed.length !== candidates.length) return fallback;
    const winners = bestHlslOverloads(parsed, types, !complete);
    return winners.length === 1 ? winners[0].index : fallback;
}
