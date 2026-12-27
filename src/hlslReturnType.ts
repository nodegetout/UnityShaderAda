import type {FunctionOccurrence, HlslFunctionIndexInputs, HlslFunctionSelection} from './hlslFunctionIndex';
import {hlslSignatureTypeAlternatives, hlslStableSignatureType} from './hlslSignatureArgument';
import {collectSignatureEdits, hasEditableSignature, sameSignatureBindings, type BoundSignature,
    type HlslSignaturePlan, type SignatureReplacement} from './hlslSignaturePlan';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments} from './shader';

function returnExpressions(body: string, offset: number, macros: ReadonlySet<string>) {
    if (/^[ \t]*#|\\(?:\r\n|\r|\n)/m.test(withoutComments(body))) return;
    const tokens = hlslTokens(cleanHlsl(body, true));
    if (tokens.some(token => macros.has(token[0]))) return;
    const returns: {start: number; end: number}[] = [];
    for (let index = 0; index < tokens.length; index++) {
        if (tokens[index][0] !== 'return') continue;
        const first = tokens[index + 1];
        const closing: string[] = [];
        let end = index + 1;
        for (; end < tokens.length; end++) {
            const value = tokens[end][0];
            if (value === ';' && !closing.length) break;
            if (value === '(' || value === '[') closing.push(value === '(' ? ')' : ']');
            else if (value === ')' || value === ']') {
                if (closing.pop() !== value) return;
            } else if (value === '{' || value === '}' || value === 'return' || value === ';') return;
        }
        if (end === index + 1 || end === tokens.length) return;
        const last = tokens[end - 1];
        returns.push({start: offset + first.index, end: offset + last.index + last[0].length});
        index = end;
    }
    if (returns.length) return returns;
}

function returnTypeEdits(occurrence: FunctionOccurrence, from: string, to: string): SignatureReplacement[] | undefined {
    if (!hasEditableSignature(occurrence) || !hlslStableSignatureType(from, occurrence.macros) ||
        !hlslStableSignatureType(to, occurrence.macros)) return;
    if (occurrence.kind === 'call') return [
        {start: occurrence.token.start, end: occurrence.token.start, text: `((${from})(`},
        {start: occurrence.token.close, end: occurrence.token.close, text: '))'}
    ];
    const {definition, returnType, returnTypeRange} = occurrence.token;
    if (returnType !== from || !returnTypeRange) return;
    const changes: SignatureReplacement[] = [{...returnTypeRange, text: to}];
    if (!definition) return changes;
    const values = returnExpressions(occurrence.source.text.slice(definition.body, definition.end),
        definition.body, occurrence.macros);
    if (!values) return;
    for (const value of values) changes.push(
        {start: value.start, end: value.start, text: `(${to})(${from})(`},
        {start: value.end, end: value.end, text: ')'});
    return changes;
}

export async function hlslReturnTypeChanges(selection: HlslFunctionSelection, file: string,
    input: HlslFunctionIndexInputs, bound: BoundSignature): Promise<HlslSignaturePlan[]> {
    if (bound.definition.kind !== 'declaration' || !bound.definition.token.returnType) return [];
    const {returnType} = bound.definition.token;
    const plans: HlslSignaturePlan[] = [];
    for (const target of hlslSignatureTypeAlternatives(returnType)) {
        if (input.cancelled()) return [];
        const edits = collectSignatureEdits(bound, occurrence => returnTypeEdits(occurrence, returnType, target));
        if (edits && await sameSignatureBindings(selection, file, input, bound, edits))
            plans.push({title: `Change return type of '${selection.name}' to '${target}'`, files: [...edits.values()]});
    }
    return plans;
}
