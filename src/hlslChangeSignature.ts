import {hlslIntrinsic} from './hlslBuiltinReference';
import {indexHlslFunction, type FunctionOccurrence, type HlslFunctionIndexInputs,
    type HlslFunctionSelection} from './hlslFunctionIndex';
import {hlslAddParameter, type HlslArgumentConfiguration} from './hlslAddParameter';
import {hlslParameterTypeChanges} from './hlslParameterType';
import {hlslReturnTypeChanges} from './hlslReturnType';
import {hlslSignatureArguments} from './hlslSignatureArgument';
import {collectSignatureEdits, hasEditableSignature, sameSignatureBindings, signatureSlotRemoval,
    type EditableSignature, type HlslSignaturePlan, type SignatureReplacement} from './hlslSignaturePlan';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments} from './shader';
import {findLocalBinding, hlslLocalProbe} from './sourceSymbols';

const specialFunctions = /^(?:sincos|frexp|modf|asuint|asfloat|asint|asdouble|atan2|ldexp|faceforward|fma|fmod|mad|dst|lit|msad4|GetAttributeAtVertex|Barrier|(?:dot[24]add_|Interlocked|EvaluateAttribute|Wave|Quad)\w+|tex(?:1D|2D|3D|CUBE)\w*|Process\w+TessFactors\w*)$/;

function swapArguments(occurrence: FunctionOccurrence, first: number, second: number): SignatureReplacement[] | undefined {
    if (!hasEditableSignature(occurrence)) return;
    const {source, token} = occurrence;
    const {text} = source;
    const slots = token.list.slots;
    if (slots.length <= Math.max(first, second)) return;
    if (occurrence.kind === 'declaration') {
        if (occurrence.token.parameters.some(parameter => parameter.hasDefault ||
            parameter.qualifier === 'out' || parameter.qualifier === 'inout')) return;
        for (const index of [first, second]) {
            const slice = cleanHlsl(text.slice(slots[index].start, slots[index].end));
            if (hlslTokens(slice).some(item => occurrence.macros!.has(item[0]))) return;
        }
    } else {
        const reader = hlslSignatureArguments(occurrence.segment, occurrence.macros);
        if (!reader.pure(occurrence.token.arguments[first]) || !reader.pure(occurrence.token.arguments[second])) return;
    }

    const payloads = [first, second].map(index => {
        const span = slots[index];
        const raw = text.slice(span.start, span.end);
        const body = raw.trim();
        const start = span.start + raw.indexOf(body);
        const end = start + body.length;
        return {start, end, body, after: text.slice(end, span.end)};
    });
    const edits = payloads.flatMap((slot, index) => {
        const moved = payloads[1 - index].body;
        // Keep a line-comment terminator between the moved item and its delimiter.
        if (/\/\/[^\r\n]*$/.test(moved) && !/[\r\n]/.test(slot.after)) return [];
        return [{start: slot.start, end: slot.end, text: moved}];
    });
    if (edits.length === 2) return edits;
}

function parameterIsUnused(occurrence: EditableSignature, index: number) {
    if (occurrence.kind !== 'declaration') return false;
    const {definition, parameters} = occurrence.token;
    const parameter = parameters[index];
    if (!definition || !parameter || parameter.qualifier === 'out' || parameter.qualifier === 'inout') return false;
    const raw = occurrence.source.text.slice(definition.body, definition.end);
    if (/^[ \t]*#|\\(?:\r\n|\n|\r)/m.test(withoutComments(raw))) return false;
    const tokens = hlslTokens(cleanHlsl(raw, true));
    if (tokens.some(token => occurrence.macros.has(token[0]))) return false;
    const spellings = tokens.filter((token, tokenIndex) => token[0] === parameter.name &&
        !['.', '->', '::'].includes(tokens[tokenIndex - 1]?.[0] ?? '') && tokens[tokenIndex + 1]?.[0] !== '::');
    if (!spellings.length) return true;

    const fn = {offset: definition.start, text: occurrence.source.text.slice(definition.start, definition.end)};
    const parameterBinding = findLocalBinding(fn, parameter.nameRange.start, occurrence.macros);
    if (parameterBinding?.kind !== 'parameter' || parameterBinding.references.length ||
        parameterBinding.declaration.start !== parameter.nameRange.start) return false;
    const probe = hlslLocalProbe(fn);
    return spellings.every(spelling => {
        const bound = probe(parameter.name, definition.body + spelling.index).declaration;
        return bound && bound.start !== parameter.nameRange.start;
    });
}

function removeParameter(occurrence: FunctionOccurrence, index: number): SignatureReplacement[] | undefined {
    if (!hasEditableSignature(occurrence)) return;
    const {text} = occurrence.source;
    const {list} = occurrence.token;
    const slot = list.slots[index];
    const read = hlslSignatureArguments(occurrence.segment, occurrence.macros);
    if (occurrence.kind === 'declaration') {
        const parameter = occurrence.token.parameters[index];
        if (!slot || !parameter || parameter.semantic || parameter.qualifier === 'out' || parameter.qualifier === 'inout') return;
        const tokens = (span: {start: number; end: number}) => hlslTokens(cleanHlsl(text.slice(span.start, span.end), true));
        if (tokens(list).some(token => occurrence.macros.has(token[0])) ||
            list.slots.some((other, position) => position !== index && tokens(other).some(token => token[0] === parameter.name))) return;
        if (parameter.defaultValue && !read.constant(parameter.defaultValue)) return;
    } else {
        // The index has already verified the visible default for an omitted argument.
        if (!slot) return [];
        if (!read.pure(occurrence.token.arguments[index])) return;
    }
    // Keep line-dependent macros in this or another program at the same physical line.
    const edit = signatureSlotRemoval(list, text, index,
        occurrence.lineSensitive || /\b__LINE__\b/.test(withoutComments(text)));
    if (edit) return [edit];
}

interface HlslSignatureOptions {
    configureArguments?: (configuration: HlslArgumentConfiguration) => void;
    parameterTypeChanges?: boolean;
}

export async function hlslChangeSignature(sel: HlslFunctionSelection, index: number | undefined, file: string,
    inputs: HlslFunctionIndexInputs, fallback?: HlslFunctionIndexInputs,
    options?: HlslSignatureOptions): Promise<HlslSignaturePlan[]> {
    if (sel.occurrence.kind === 'entry' || hlslIntrinsic(sel.name) || specialFunctions.test(sel.name)) return [];
    const primary = {...inputs, signature: true};
    let input = primary;
    let bound = await indexHlslFunction(sel, file, input);
    if (!bound && fallback && !input.cancelled()) {
        input = {...fallback, signature: true};
        bound = await indexHlslFunction(sel, file, input);
    }
    if (!bound && index !== undefined && sel.occurrence.kind === 'call' && !input.cancelled())
        return hlslAddParameter(sel, index, file, primary, input === primary ? undefined : input, options?.configureArguments);
    if (!bound || bound.ambiguous || !bound.safe || bound.definition.kind !== 'declaration' || input.cancelled() ||
        bound.occurrences.some(occurrence => occurrence.kind === 'entry')) return [];
    if (index === undefined) return hlslReturnTypeChanges(sel, file, input, bound);
    const parameters = bound.definition.token.parameters;
    if (index < 0 || index >= parameters.length) return [];
    const name = sel.occurrence.kind === 'declaration' ? sel.occurrence.token.parameters[index]?.name :
        parameters[index].name;
    if (!name) return [];
    const result: HlslSignaturePlan[] = [];
    for (const delta of [-1, 1]) {
        const other = index + delta;
        if (other < 0 || other >= parameters.length || input.cancelled()) continue;
        const changes = collectSignatureEdits(bound, occurrence => swapArguments(occurrence, index, other));
        if (changes && await sameSignatureBindings(sel, file, input, bound, changes))
            result.push({title: `Move parameter '${name}' ${delta < 0 ? 'left' : 'right'}`, files: [...changes.values()]});
    }
    const definition = bound.occurrences.find(occurrence => occurrence.kind === 'declaration' && !occurrence.token.prototype);
    if (definition && hasEditableSignature(definition) && parameterIsUnused(definition, index) && !input.cancelled()) {
        const changes = collectSignatureEdits(bound, occurrence => removeParameter(occurrence, index));
        if (changes && await sameSignatureBindings(sel, file, input, bound, changes))
            result.push({title: `Remove unused parameter '${name}'`, files: [...changes.values()]});
    }
    if (options?.parameterTypeChanges)
        result.push(...await hlslParameterTypeChanges(sel, index, file, input, bound));
    return result;
}
