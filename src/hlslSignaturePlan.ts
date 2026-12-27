import {hlslPrograms, indexHlslFunction, type FunctionOccurrence, type HlslFunctionIndexInputs,
    type HlslFunctionSelection} from './hlslFunctionIndex';
import type {HlslParameterList} from './hlslFunctionBindings';
import {withoutComments} from './shader';
import type {SourceSnapshot} from './shaderRefactorIndex';

export interface SignatureReplacement { start: number; end: number; text: string }

export interface HlslSignatureEdit {
    source: SourceSnapshot;
    replacements: SignatureReplacement[];
}

export interface HlslSignaturePlan {
    title: string;
    files: HlslSignatureEdit[];
}

type Index = NonNullable<Awaited<ReturnType<typeof indexHlslFunction>>>;
export type BoundSignature = Extract<Index, {ambiguous: false}>;
type EditableOccurrence = FunctionOccurrence & {kind: 'declaration' | 'call'};
export type EditableSignature = EditableOccurrence & {
    macros: ReadonlySet<string>;
    segment: NonNullable<FunctionOccurrence['segment']>;
};

export function hasEditableSignature(occurrence: FunctionOccurrence): occurrence is EditableSignature {
    if (occurrence.kind === 'entry' || !occurrence.macros || !occurrence.segment) return false;
    if (occurrence.kind === 'declaration' &&
        (occurrence.token.semantic || occurrence.token.attributed || occurrence.token.external)) return false;
    const list = withoutComments(occurrence.source.text.slice(occurrence.token.list.start, occurrence.token.list.end));
    return !/^[ \t]*#|\\(?:\r\n|\n|\r)/m.test(list);
}

export function signatureSlotRemoval(list: HlslParameterList, text: string, index: number, keepLines = false) {
    const slot = list.slots[index];
    if (!slot) return;
    let start = slot.start;
    let end = slot.end;
    let retained = '';
    if (index > 0) {
        start--; // Remove the preceding comma, keeping the prior slot intact.
        if (index === list.slots.length - 1) end -= /\s*$/.exec(text.slice(slot.start, slot.end))![0].length;
    } else if (list.slots.length > 1) {
        const next = list.slots[1];
        const nextPrefix = /^\s*/.exec(text.slice(next.start, next.end))![0];
        end = next.start;
        if (!/[\r\n]/.test(nextPrefix)) {
            end += nextPrefix.length;
            retained = /^\s*/.exec(text.slice(slot.start, slot.end))![0];
        }
    }
    if (keepLines) {
        const original = text.slice(start, end).match(/\r\n|\r|\n/g) ?? [];
        const kept = retained.match(/\r\n|\r|\n/g)?.length ?? 0;
        const indent = /[ \t]*$/.exec(retained)!;
        retained = retained.slice(0, indent.index) + original.slice(kept).join('') + indent[0];
    }
    return {start, end, text: retained};
}

export function collectSignatureEdits(bound: BoundSignature, edit: (occurrence: FunctionOccurrence) => SignatureReplacement[] | undefined) {
    const grouped = new Map<string, HlslSignatureEdit>();
    for (const occurrence of bound.occurrences) {
        const edits = edit(occurrence);
        if (!edits) return;
        if (!edits.length) continue;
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

function updatedOffset(offset: number, edits: readonly SignatureReplacement[] = []) {
    let result = offset;
    for (const edit of edits) {
        if (edit.end > offset) break;
        result += edit.text.length - (edit.end - edit.start);
    }
    return result;
}

export function signatureOverlay(input: HlslFunctionIndexInputs, edits: ReadonlyMap<string, HlslSignatureEdit>) {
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
        if (!remapped) return;
        programs.push(remapped);
    }
    return {...input, programs, read: async (file: string) => snapshots.get(file) ?? await input.read(file)};
}

export async function sameSignatureBindings(sel: HlslFunctionSelection, file: string, input: HlslFunctionIndexInputs,
    bound: BoundSignature, edits: ReadonlyMap<string, HlslSignatureEdit>,
    originalOffset: (file: string, offset: number) => number = (_file, offset) => offset) {
    const changedInputs = signatureOverlay(input, edits);
    if (!changedInputs) return false;
    const movedSelection = {...sel, offset: updatedOffset(sel.offset, edits.get(file)?.replacements)};
    const changed = await indexHlslFunction(movedSelection, file, changedInputs);
    if (!changed || changed.ambiguous || !changed.safe || changed.occurrences.length !== bound.occurrences.length) return false;

    const offset = (occurrence: FunctionOccurrence) => updatedOffset(originalOffset(occurrence.source.file, occurrence.token.start),
        edits.get(occurrence.source.file)?.replacements);
    const before = bound.definition;
    const after = changed.definition;
    if (before.source.file !== after.source.file || offset(before) !== after.token.start) return false;
    const related = new Set(changed.occurrences.map(occurrence =>
        occurrence.source.file + '\0' + occurrence.kind + '\0' + occurrence.token.start));
    return bound.occurrences.every(occurrence => related.has(occurrence.source.file + '\0' + occurrence.kind + '\0' + offset(occurrence)));
}
