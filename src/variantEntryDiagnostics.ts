import {computeKernels} from './computeKernels';
import {scanHlslDirectives, scanHlslFunctionBindings} from './hlslFunctionBindings';
import {cleanHlsl} from './hlslSignatures';
import type {Segment} from './shader';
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
    const scopes = analysis.sources.flatMap(source => source.segments.map(segment => ({segment, uncertain: source.uncertain})));
    const parsed = new Map<Segment, ReturnType<typeof scanHlslFunctionBindings>>();
    const bindings = new Map<string, EntryState['state']>();
    const macroNames = analysis.macroNames;
    let usesMacro: boolean | undefined;
    const kernelEntries = kind === 'compute' ? computeKernels(original)
        .filter(entry => entry.name === kernel && original.startsWith(entry.name, entry.offset))
        .map(({name, offset}) => ({name, start: offset, end: offset + name.length})) : [];
    const states: EntryState[] = [];
    function resolveEntry(name: string): EntryState['state'] {
        if (macroNames.has(name)) return 'unknown';
        let uncertain = false;
        const identifier = new RegExp('\\b' + name + '\\b');
        for (const scope of scopes) {
            if (!identifier.test(scope.segment.text)) continue;
            let syntax = parsed.get(scope.segment);
            if (!syntax) {
                syntax = scanHlslFunctionBindings(scope.segment);
                parsed.set(scope.segment, syntax);
            }
            for (const candidate of syntax.declarations) {
                if (candidate.name !== name || candidate.prototype || candidate.qualified) continue;
                const body = candidate.definition;
                if (body && !scope.uncertain.some(range => range.start <= body.body && body.start < range.end)) {
                    return 'resolved';
                }
                uncertain = true;
            }
            uncertain ||= syntax.uncertainNames.includes(name);
        }
        if (uncertain) return 'unknown';
        // The projection preserves macros as source tokens. A macro used in
        // code may generate an otherwise invisible entry definition.
        usesMacro ??= scopes.some(({segment}) => {
            for (const token of cleanHlsl(segment.text).matchAll(/[A-Za-z_]\w*/g)) {
                if (macroNames.has(token[0])) return true;
            }
            return false;
        });
        return usesMacro ? 'unknown' : 'missing';
    }

    for (const source of matching) {
        for (const segment of source.segments) {
            const entries: EntryLocation[] = kind === 'compute' ? kernelEntries :
                scanHlslDirectives({offset: segment.offset, text: original.slice(segment.offset, segment.offset + segment.text.length)})
                    .entries.filter(entry => entry.stage !== 'kernel');
            for (const {name, start, end} of entries) {
                if (source.inactive.some(range => range.start <= start && end <= range.end)) continue;
                const uncertain = source.uncertain.some(range => range.start < end && start < range.end);
                let state = bindings.get(name);
                if (!uncertain && !state) {
                    state = resolveEntry(name);
                    bindings.set(name, state);
                }
                states.push({name, start, end, state: uncertain ? 'unknown' : state ?? 'unknown'});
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
