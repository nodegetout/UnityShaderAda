import {hlslIntrinsic} from './hlslBuiltinReference';
import {hlslPrograms, indexHlslFunction, type FunctionOccurrence, type HlslFunctionIndexInputs,
    type HlslFunctionSelection} from './hlslFunctionIndex';
import {hlslSignatureArguments} from './hlslSignatureArgument';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments} from './shader';
import type {SourceSnapshot} from './shaderRefactorIndex';

interface Replacement { start: number; end: number; text: string }

export interface HlslSignatureEdit {
    source: SourceSnapshot;
    replacements: Replacement[];
}

export interface HlslSignatureMove {
    title: string;
    files: HlslSignatureEdit[];
}

type Index = NonNullable<Awaited<ReturnType<typeof indexHlslFunction>>>;
type BoundIndex = Extract<Index, {ambiguous: false}>;

const specialFunctions = /^(?:sincos|frexp|modf|asuint|asfloat|asint|asdouble|atan2|ldexp|faceforward|fma|fmod|mad|dst|lit|msad4|GetAttributeAtVertex|Barrier|(?:dot[24]add_|Interlocked|EvaluateAttribute|Wave|Quad)\w+|tex(?:1D|2D|3D|CUBE)\w*|Process\w+TessFactors\w*)$/;

function swapArguments(occurrence: FunctionOccurrence, first: number, second: number): Replacement[] | undefined {
    if (occurrence.kind === 'entry' || !occurrence.macros || !occurrence.segment) return;
    const {source, token} = occurrence;
    const {text} = source;
    const slots = token.list.slots;
    if (slots.length <= Math.max(first, second)) return;
    const list = withoutComments(text.slice(token.list.start, token.list.end));
    if (/^[ \t]*#|\\(?:\r\n|\n|\r)/m.test(list)) return;
    if (occurrence.kind === 'declaration') {
        if (occurrence.token.parameters.some(parameter => parameter.hasDefault ||
            parameter.qualifier === 'out' || parameter.qualifier === 'inout') ||
            occurrence.token.attributed || occurrence.token.semantic) return;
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
    return payloads.flatMap((slot, index) => {
        const moved = payloads[1 - index].body;
        // Keep a line-comment terminator between the moved item and its delimiter.
        if (/\/\/[^\r\n]*$/.test(moved) && !/[\r\n]/.test(slot.after)) return [];
        return [{start: slot.start, end: slot.end, text: moved}];
    });
}

function collect(bound: BoundIndex, from: number, to: number) {
    const grouped = new Map<string, HlslSignatureEdit>();
    for (const occurrence of bound.occurrences) {
        const edits = swapArguments(occurrence, from, to);
        if (edits?.length !== 2) return;
        const file = occurrence.source.file;
        if (!grouped.has(file)) grouped.set(file, {source: occurrence.source, replacements: []});
        grouped.get(file)!.replacements.push(...edits);
    }
    for (const file of grouped.values()) {
        file.replacements.sort((a, b) => a.start - b.start);
        if (file.replacements.some((item, index) => index > 0 && file.replacements[index - 1].end > item.start)) return;
    }
    return grouped;
}

function updatedOffset(offset: number, edits: readonly Replacement[] = []) {
    let result = offset;
    for (const edit of edits) {
        if (edit.end > offset) break;
        result += edit.text.length - (edit.end - edit.start);
    }
    return result;
}

async function sameBindings(sel: HlslFunctionSelection, file: string, input: HlslFunctionIndexInputs, bound: BoundIndex,
    edits: ReadonlyMap<string, HlslSignatureEdit>) {
    const snapshots = new Map<string, SourceSnapshot>();
    for (const {source, replacements} of edits.values()) {
        let text = source.text;
        for (const item of [...replacements].reverse()) text = text.slice(0, item.start) + item.text + text.slice(item.end);
        snapshots.set(source.file, {...source, text});
    }
    const programs = [];
    for (const program of input.programs) {
        const saved = snapshots.get(program.file);
        const remapped = saved ? hlslPrograms(saved.file, saved.text).find(candidate => candidate.id === program.id) : program;
        if (!remapped) return false;
        programs.push(remapped);
    }
    const movedSelection = {...sel, offset: updatedOffset(sel.offset, edits.get(file)?.replacements)};
    const changed = await indexHlslFunction(movedSelection, file, {...input, programs,
        read: async name => snapshots.get(name) ?? await input.read(name)});
    if (!changed || changed.ambiguous || !changed.safe || changed.occurrences.length !== bound.occurrences.length) return false;

    const before = bound.definition;
    const after = changed.definition;
    if (before.source.file !== after.source.file ||
        updatedOffset(before.token.start, edits.get(before.source.file)?.replacements) !== after.token.start) return false;
    const related = new Set(changed.occurrences.map(occurrence =>
        occurrence.source.file + '\0' + occurrence.kind + '\0' + occurrence.token.start));
    return bound.occurrences.every(occurrence => related.has(occurrence.source.file + '\0' + occurrence.kind + '\0' +
        updatedOffset(occurrence.token.start, edits.get(occurrence.source.file)?.replacements)));
}

export async function hlslChangeSignature(sel: HlslFunctionSelection, index: number, file: string,
    inputs: HlslFunctionIndexInputs, fallback?: HlslFunctionIndexInputs): Promise<HlslSignatureMove[]> {
    if (sel.occurrence.kind === 'entry' || hlslIntrinsic(sel.name) || specialFunctions.test(sel.name)) return [];
    let input = {...inputs, signature: true};
    let bound = await indexHlslFunction(sel, file, input);
    if (!bound && fallback && !input.cancelled()) {
        input = {...fallback, signature: true};
        bound = await indexHlslFunction(sel, file, input);
    }
    if (!bound || bound.ambiguous || !bound.safe || bound.definition.kind !== 'declaration' || input.cancelled() ||
        bound.occurrences.some(occurrence => occurrence.kind === 'entry')) return [];
    const parameters = bound.definition.token.parameters;
    if (index < 0 || index >= parameters.length) return [];
    const name = sel.occurrence.kind === 'declaration' ? sel.occurrence.token.parameters[index]?.name :
        parameters[index].name;
    if (!name) return [];
    const result: HlslSignatureMove[] = [];
    for (const delta of [-1, 1]) {
        const other = index + delta;
        if (other < 0 || other >= parameters.length || input.cancelled()) continue;
        const changes = collect(bound, index, other);
        if (changes && await sameBindings(sel, file, input, bound, changes))
            result.push({title: `Move parameter '${name}' ${delta < 0 ? 'left' : 'right'}`, files: [...changes.values()]});
    }
    return result;
}
