import { visibleMacros } from './macroCompletion';
import { Segment } from './shader';
import { declaredShaderKeywords } from './shaderKeywordCompletion';
import { visibleSourceSymbols, SourceSymbol } from './sourceSymbols';

type ProgramItem = SourceSymbol | {name: string; kind: 'macro' | 'keyword'; detail: string};

export interface ProgramCompletion {
    items: ProgramItem[];
    useLanguageKeywords: boolean;
}

export function programCompletion(source: string, segments: Segment[], offset: number): ProgramCompletion {
    const [active, ...shared] = segments.map(segment => ({
        offset: segment.offset,
        text: source.slice(segment.offset, segment.offset + segment.text.length)
    }));
    if (!active) return {items: [], useLanguageKeywords: true};
    const line = source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset);
    if (/^[ \t]*#[ \t]*pragma[ \t]+(?:vertex|fragment|surface|hull|domain|geometry)[ \t]+\w*$/.test(line)) {
        const items = visibleSourceSymbols([active, ...shared], offset, true);
        return {items, useLanguageKeywords: false};
    }
    const condition = /^[ \t]*#[ \t]*(?:if|elif|ifdef|ifndef)\b/.test(line);
    const undef = /^[ \t]*#[ \t]*undef\b/.test(line);
    if (!condition && !undef && /^[ \t]*#/.test(line))
        return {items: [], useLanguageKeywords: true};
    if (/\.\s*(?:[A-Za-z_]\w*)?$/.test(line))
        return {items: [], useLanguageKeywords: false};

    const items = new Map<string, ProgramItem>();
    if (!condition && !undef) {
        for (const item of visibleSourceSymbols([active, ...shared], offset)) items.set(item.name, item);
    }
    const sharedSources = shared.map(segment => segment.text);
    const activePrefix = active.text.slice(0, offset - active.offset);
    for (const name of visibleMacros([...sharedSources, activePrefix]))
        items.set(name, {name, kind: 'macro', detail: 'HLSL macro'});
    if (!undef) {
        for (const name of declaredShaderKeywords([...sharedSources, active.text])) {
            if (!items.has(name)) items.set(name, {name, kind: 'keyword', detail: 'Unity shader keyword'});
        }
    }
    return {items: [...items.values()], useLanguageKeywords: !condition && !undef};
}
