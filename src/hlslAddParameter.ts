import {indexHlslFunction, type FunctionOccurrence, type HlslFunctionIndexInputs, type HlslFunctionSelection} from './hlslFunctionIndex';
import {hlslSignatureArguments} from './hlslSignatureArgument';
import {collectSignatureEdits, hasEditableSignature, sameSignatureBindings, signatureOverlay, signatureSlotRemoval,
    type EditableSignature, type HlslSignatureEdit, type HlslSignaturePlan, type SignatureReplacement} from './hlslSignaturePlan';
import {cleanHlsl, hlslTokens} from './hlslSignatures';
import {withoutComments} from './shader';
import {isHlslIdentifierForRename} from './sourceSymbols';

const whitespace = /^[ \t\r\n]*/;
const lineBreak = /[\r\n]/;

function insertItem(occurrence: EditableSignature, index: number, item: string): SignatureReplacement | undefined {
    const {text} = occurrence.source;
    const {list} = occurrence.token;
    const lineSensitive = occurrence.lineSensitive || /\b__LINE__\b/.test(withoutComments(text));
    if (occurrence.kind === 'declaration' && !occurrence.token.parameters.length && list.slots.length) {
        const original = cleanHlsl(text.slice(list.start, list.end));
        if (original.trim() !== 'void') return;
        const start = list.start + original.indexOf('void');
        return {start, end: start + 4, text: item};
    }
    if (index > list.slots.length) return;
    if (!list.slots.length) return {start: list.start, end: list.start, text: item};
    const slot = list.slots[index];
    if (slot) {
        const prefix = whitespace.exec(text.slice(slot.start, slot.end))![0];
        if (lineSensitive && lineBreak.test(prefix)) return {start: slot.start, end: slot.start, text: ' ' + item + ','};
        if (prefix || index > 0) return {start: slot.start, end: slot.start, text: prefix + item + ','};
        const next = list.slots[1];
        const separator = next && !whitespace.exec(text.slice(next.start, next.end))![0] ? ',' : ', ';
        return {start: slot.start, end: slot.start, text: item + separator};
    }
    const last = list.slots.at(-1)!;
    const raw = text.slice(last.start, last.end);
    // A comma following a line comment belongs after its terminator.
    if (/\/\/[^\r\n]*$/.test(raw.trimEnd())) return {start: last.end, end: last.end, text: ', ' + item};
    const ending = raw.trimEnd();
    const start = last.start + ending.length;
    const prefix = whitespace.exec(raw)![0];
    const separator = !lineSensitive && lineBreak.test(prefix) ? ',' + prefix : ', ';
    return {start, end: start, text: separator + item};
}

function sameSite(occurrence: FunctionOccurrence, file: string, start: number) {
    return occurrence.source.file === file && occurrence.token.start === start;
}

export async function hlslAddParameter(sel: HlslFunctionSelection, index: number, file: string,
    primary: HlslFunctionIndexInputs, fallback?: HlslFunctionIndexInputs): Promise<HlslSignaturePlan[]> {
    if (sel.occurrence.kind !== 'call' || primary.cancelled()) return [];
    const source = await primary.read(file);
    const extra = sel.occurrence.token.arguments[index];
    const list = sel.occurrence.token.list;
    if (!source || !extra || !list.slots[index]) return [];
    const originalSource = source;
    const removed = signatureSlotRemoval(list, source.text, index, true)!;
    const scratch = new Map([[file, {source, replacements: [removed]}]]);
    let input = primary;
    const reduced = signatureOverlay(input, scratch);
    if (!reduced) return [];
    let bound = await indexHlslFunction(sel, file, reduced);
    if (!bound && fallback && !input.cancelled()) {
        input = fallback;
        const standalone = signatureOverlay(input, scratch);
        if (!standalone) return [];
        bound = await indexHlslFunction(sel, file, standalone);
    }
    if (!bound || bound.ambiguous || !bound.safe || bound.definition.kind !== 'declaration' ||
        bound.definition.token.parameters.length + 1 !== sel.occurrence.token.arguments.length || input.cancelled()) return [];
    const baseline = bound;
    const origin = baseline.occurrences.find(occurrence => occurrence.kind === 'call' && sameSite(occurrence, file, sel.offset));
    if (!origin || !hasEditableSignature(origin)) return [];
    const deletedLength = removed.end - removed.start - removed.text.length;
    const virtualEnd = removed.start + removed.text.length;
    const originalOffset = (name: string, at: number) => name === file && at >= virtualEnd ? at + deletedLength : at;
    const virtualSegment = origin.segment;
    const sourceSegment = {offset: virtualSegment.offset,
        text: source.text.slice(virtualSegment.offset, virtualSegment.offset + virtualSegment.text.length + deletedLength)};
    const proposal = hlslSignatureArguments(sourceSegment, origin.macros).suggestedParameter(extra);
    if (!proposal) return [];

    const forbidden = new Set<string>();
    for (const occurrence of baseline.occurrences) {
        if (!hasEditableSignature(occurrence)) return [];
        for (const macro of occurrence.macros) forbidden.add(macro);
        const {token} = occurrence;
        const original = sameSite(occurrence, file, sel.offset);
        const raw = original ? source.text.slice(list.start, list.end) :
            occurrence.source.text.slice(token.list.start, token.list.end);
        const words = hlslTokens(cleanHlsl(raw, true));
        if (words.some(word => occurrence.macros.has(word[0]))) return [];
        if (occurrence.kind === 'declaration') {
            for (const word of words) forbidden.add(word[0]);
            const fn = occurrence.token.definition;
            if (fn) {
                const body = occurrence.source.text.slice(fn.body, fn.end);
                if (/^[ \t]*#|\\(?:\r\n|\r|\n)/m.test(withoutComments(body))) return [];
                const tokens = hlslTokens(cleanHlsl(body, true));
                // Macro expansions may introduce a reference that the new name would capture.
                if (tokens.some(word => occurrence.macros.has(word[0]))) return [];
                for (const word of tokens) forbidden.add(word[0]);
            }
        }
    }
    const base = proposal.name && isHlslIdentifierForRename(proposal.name) ? proposal.name : 'newParameter';
    let name = base;
    for (let suffix = 2; forbidden.has(name); suffix++) name = base + String(suffix);
    const parameter = `${proposal.type} ${name}`;
    const otherValue = proposal.constant ? cleanHlsl(source.text.slice(extra.start, extra.end), true).trim().replace(/\s+/g, ' ') :
        `(${proposal.type})0`;

    function planEdits(optional: FunctionOccurrence | undefined) {
        const edits = collectSignatureEdits(baseline, occurrence => {
            if (!hasEditableSignature(occurrence)) return;
            if (occurrence.kind === 'call' && (optional || sameSite(occurrence, file, sel.offset))) return [];
            const item = occurrence.kind === 'call' ? otherValue : occurrence === optional ? `${parameter} = ${otherValue}` : parameter;
            // A portable value in the initiating call can expand differently at
            // another caller or in the header that will hold its default.
            if (hlslTokens(item).some(token => occurrence.macros.has(token[0]))) return;
            const edit = insertItem(occurrence, index, item);
            if (edit) return [edit];
        });
        if (!edits) return;
        const changedOrigin = edits.get(file);
        if (changedOrigin) {
            const replacements = [];
            for (const edit of changedOrigin.replacements) {
                // An actual edit cannot be placed within the temporary deletion.
                if (edit.end > removed.start && edit.start < virtualEnd) return;
                if (edit.end <= removed.start && edit.start < removed.start) replacements.push(edit);
                else replacements.push({...edit, start: originalOffset(file, edit.start), end: originalOffset(file, edit.end)});
            }
            edits.set(file, {source: originalSource, replacements});
        }
        return edits;
    }

    const declarations = baseline.occurrences.filter(item => item.kind === 'declaration');
    const priorDefaults = declarations.filter(item => item.token.parameters.slice(0, index).some(param => param.hasDefault));
    const plans: HlslSignaturePlan[] = [];
    if (!priorDefaults.length) {
        const required = planEdits(undefined);
        if (required && await sameSignatureBindings(sel, file, input, baseline, required, originalOffset))
            plans.push({
                title: proposal.constant ? `Add parameter '${name}' to signature and calls` :
                    `Add parameter '${name}' (use zero at other calls)`,
                files: [...required.values()]
            });
    }
    // A declaration that spells an earlier default must also spell the new one.
    // When there is no earlier default, try the visible declarations in index order.
    const carriers = priorDefaults.length ? priorDefaults : declarations;
    if (priorDefaults.length <= 1) for (const declaration of carriers) {
        if (input.cancelled()) break;
        if (!declaration.token.parameters.slice(index).every(param => param.hasDefault)) continue;
        const optional = planEdits(declaration);
        if (optional && await sameSignatureBindings(sel, file, input, baseline, optional, originalOffset)) {
            plans.push({
                title: proposal.constant ? `Add optional parameter '${name}' with selected default` :
                    `Add optional parameter '${name}' (default to zero)`,
                files: [...optional.values()]
            });
            break;
        }
    }
    return plans;
}
