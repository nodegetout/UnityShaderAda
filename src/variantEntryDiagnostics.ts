import {computeKernels} from './computeKernels';
import {scanHlslDirectives} from './hlslFunctionBindings';
import {cleanHlsl} from './hlslSignatures';
import {functionOffset} from './shader';
import type {VariantAnalysis} from './variantAnalysis';

export interface EntryLocation {name: string; start: number; end: number}
export interface EntryState extends EntryLocation {
    state: 'missing' | 'resolved' | 'inactive' | 'unknown';
}

export function variantEntryStates(analysis: VariantAnalysis | undefined, file: string, original: string,
    kind: 'shader' | 'compute', kernel?: string): EntryState[] | undefined {
    if (!analysis?.complete || (kind === 'compute' && !kernel)) return;
    const matching = analysis.sources.filter(source => source.file === file && source.pragmas);
    if (matching.some(source => source.originalText !== original)) return;
    const segments = analysis.sources.flatMap(source => source.segments);
    let usesMacro: boolean | undefined;
    const kernelEntries = kind === 'compute' ? computeKernels(original)
        .filter(entry => entry.name === kernel && original.startsWith(entry.name, entry.offset))
        .map(({name, offset}) => ({name, start: offset, end: offset + name.length})) : [];
    const states: EntryState[] = [];

    for (const source of matching) {
        for (const segment of source.segments) {
            const entries: EntryLocation[] = kind === 'compute' ? kernelEntries :
                scanHlslDirectives({offset: segment.offset, text: original.slice(segment.offset, segment.offset + segment.text.length)})
                    .entries.filter(entry => entry.stage !== 'kernel');
            for (const {name, start, end} of entries) {
                if (source.inactive.some(range => range.start <= start && end <= range.end)) continue;
                const uncertain = source.uncertain.some(range => range.start < end && start < range.end);
                let state: EntryState['state'] = 'unknown';
                if (!uncertain && !analysis.macroNames.has(name)) {
                    if (segments.some(scope => functionOffset(scope, name) !== undefined)) {
                        state = 'resolved';
                    } else {
                        // The projection preserves macros as source tokens. A macro used in
                        // code may generate an otherwise invisible entry definition.
                        usesMacro ??= segments.some(scope => {
                            for (const token of cleanHlsl(scope.text).matchAll(/[A-Za-z_]\w*/g)) {
                                if (analysis.macroNames.has(token[0])) return true;
                            }
                            return false;
                        });
                        if (!usesMacro) state = 'missing';
                    }
                }
                states.push({name, start, end, state});
            }
        }
    }
    return states;
}

export function agreedMissingEntries(states: readonly EntryState[]): EntryLocation[] {
    const decisions = new Map<number, EntryLocation | null>();
    for (const {name, start, end, state} of states) {
        if (state === 'inactive' || decisions.get(start) === null) continue;
        decisions.set(start, state === 'missing' ? {name, start, end} : null);
    }
    return [...decisions.values()].filter((entry): entry is EntryLocation => entry !== null)
        .sort((left, right) => left.start - right.start);
}
