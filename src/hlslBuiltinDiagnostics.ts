import {hlslIntrinsic} from './hlslBuiltinReference';
import {hlslIntrinsicCalls, type HlslIntrinsicCall} from './hlslIntrinsicCalls';
import {hlslSignatures} from './hlslSignatures';
import {Segment, withoutComments} from './shader';

export function hlslArgumentIssues(segments: readonly Segment[], canCheck?: (call: HlslIntrinsicCall) => boolean) {
    const active = segments[0];
    if (!active || (!canCheck && segments.some(segment => {
        const source = withoutComments(segment.text);
        // Includes, conditional branches and macros can change the calls before compilation.
        return /^[ \t]*#[ \t]*(?!pragma\b)[A-Za-z_]/m.test(source) ||
            /^[ \t]*#[ \t]*pragma[ \t]+kernel[ \t]+\w+[ \t]+\S/m.test(source);
    }))) return [];
    const arities = new Map<string, number[]>();
    const calls = hlslIntrinsicCalls(active.text, name => {
        const found = arities.get(name);
        if (found) return found;
        const reference = hlslIntrinsic(name);
        const counts = reference && !hlslSignatures(segments, name).length
            ? [...new Set(reference.signatures.map(signature => signature.parameters.length))] : [];
        arities.set(name, counts);
        return counts;
    });
    return calls.filter(call => !call.acceptedArities.includes(call.argumentCount) && (!canCheck || canCheck(call)))
        .map(call => ({
            start: active.offset + call.start,
            end: active.offset + call.end,
            message: `${call.name} expects ${call.acceptedArities.join(' or ')} arguments but received ${call.argumentCount}.`
        }));
}
