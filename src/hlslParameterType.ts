import type {FunctionOccurrence, HlslFunctionIndexInputs, HlslFunctionSelection} from './hlslFunctionIndex';
import {hlslSignatureArguments, hlslStableSignatureType} from './hlslSignatureArgument';
import {collectSignatureEdits, hasEditableSignature, sameSignatureBindings, type BoundSignature,
    type HlslSignaturePlan, type SignatureReplacement} from './hlslSignaturePlan';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments} from './shader';

const portableNumeric = /^(int|uint|float)([2-4](?:x[2-4])?)?$/;
const types = ['float', 'int', 'uint'];

function parameterTypeEdits(occurrence: FunctionOccurrence, index: number, from: string, to: string): SignatureReplacement[] | undefined {
    if (!hasEditableSignature(occurrence) || !hlslStableSignatureType(to, occurrence.macros)) return;
    const {text} = occurrence.source;
    if (occurrence.kind === 'call') {
        const argument = occurrence.token.arguments[index];
        if (!argument || hlslSignatureArguments(occurrence.segment, occurrence.macros).exact(argument) !== from) return;
        const value = text.slice(argument.start, argument.end);
        return [{start: argument.start, end: argument.end, text: `(${to})(${value})`}];
    }
    const {parameters, list, definition} = occurrence.token;
    const parameter = parameters[index];
    if (!parameter || parameter.type !== from || parameter.semantic || parameter.hasDefault ||
        parameter.qualifier === 'out' || parameter.qualifier === 'inout' || occurrence.macros.has(from)) return;
    const slot = list.slots[index];
    const prefix = hlslTokens(cleanHlsl(text.slice(slot.start, parameter.nameRange.start), true));
    const type = prefix.at(-1);
    if (!type || type[0] !== from || prefix.length > 2 || prefix.length === 2 && prefix[0][0] !== 'in') return;
    const start = slot.start + type.index;
    const changes: SignatureReplacement[] = [{start, end: start + from.length, text: to}];
    if (!definition) return changes;

    const body = text.slice(definition.body, definition.end);
    const mask = withoutComments(body);
    if (/^[ \t]*#|\\(?:\r\n|\r|\n)/m.test(mask)) return;
    const bodyTokens = hlslTokens(cleanHlsl(body, true));
    if (bodyTokens.some(token => occurrence.macros.has(token[0]))) return;
    const arguments_ = hlslTokens(cleanHlsl(text.slice(list.start, list.end), true));
    if (arguments_.some(token => occurrence.macros.has(token[0]))) return;

    // Keep the original body bound to its original type. A fresh parameter
    // name avoids altering overload choices and lvalue uses inside the body.
    const occupied = new Set([...occurrence.macros, ...bodyTokens.map(token => token[0]), ...arguments_.map(token => token[0])]);
    const {name, nameRange} = parameter;
    const stem = 'converted' + name.slice(0, 1).toUpperCase() + name.slice(1);
    let converted = stem;
    for (let suffix = 2; occupied.has(converted); suffix++) converted = stem + suffix;
    const insertion = definition.body + 1;
    const separator = /\s/.test(text[insertion]) ? '' : ' ';
    changes.push({...nameRange, text: converted},
        {start: insertion, end: insertion, text: ` ${from} ${name} = (${from})${converted};${separator}`});
    return changes;
}

export async function hlslParameterTypeChanges(selection: HlslFunctionSelection, index: number, file: string,
    input: HlslFunctionIndexInputs, bound: BoundSignature): Promise<HlslSignaturePlan[]> {
    if (bound.definition.kind !== 'declaration') return [];
    const parameter = bound.definition.token.parameters[index];
    const match = parameter && portableNumeric.exec(parameter.type);
    if (!match) return [];
    const name = selection.occurrence.kind === 'declaration' ?
        selection.occurrence.token.parameters[index]?.name : parameter.name;
    const plans: HlslSignaturePlan[] = [];
    for (const base of types) {
        if (input.cancelled()) return [];
        if (base === match[1]) continue;
        const target = base + (match[2] ?? '');
        const edits = collectSignatureEdits(bound, occurrence => parameterTypeEdits(occurrence, index, parameter.type, target));
        if (edits && await sameSignatureBindings(selection, file, input, bound, edits))
            plans.push({title: `Change parameter '${name}' type to '${target}'`, files: [...edits.values()]});
    }
    return plans;
}
