import { hlslLogicalLinePrefix, isShaderEntryCompletion } from './hlslPragmaEntries';
import { unknownMacro } from './preprocessor';
import { visibleMacros } from './macroCompletion';
import { Segment } from './shader';
import { declaredShaderKeywords } from './shaderKeywordCompletion';
import { visibleSourceSymbols, SourceSymbol } from './sourceSymbols';
import { compilerMacroNames } from './variantEnvironment';

type ProgramItem = SourceSymbol | {name: string; kind: 'macro' | 'keyword'; detail: string};

export interface ProgramCompletion {
    items: ProgramItem[];
    useLanguageKeywords: boolean;
    entryCompletion?: true;
}

export function programCompletion(source: string, segments: Segment[], offset: number,
    variant?: {macros?: ReadonlyMap<string, string>; keywords: string[]; dependencies?: Segment[]}): ProgramCompletion {
    const [active, ...shared] = variant ? segments : segments.map(segment => ({
        offset: segment.offset,
        text: source.slice(segment.offset, segment.offset + segment.text.length)
    }));
    if (!active) return {items: [], useLanguageKeywords: true};
    const line = hlslLogicalLinePrefix(source, offset);
    if (isShaderEntryCompletion(line)) {
        const items = visibleSourceSymbols([active, ...shared], offset, true);
        return {items, useLanguageKeywords: false, entryCompletion: true};
    }
    const condition = /^[ \t]*#[ \t]*(?:if|elif|ifdef|ifndef)\b/.test(line);
    const undef = /^[ \t]*#[ \t]*undef\b/.test(line);
    if (!condition && !undef && /^[ \t]*#/.test(line))
        return {items: [], useLanguageKeywords: true};
    if (/\.\s*(?:[A-Za-z_]\w*)?$/.test(line))
        return {items: [], useLanguageKeywords: false};

    const items = new Map<string, ProgramItem>();
    if (!condition && !undef) {
        for (const item of visibleSourceSymbols([active, ...(variant?.dependencies ?? []), ...shared], offset))
            items.set(item.name, item);
    }
    const sharedSources = shared.map(segment => segment.text);
    const activePrefix = active.text.slice(0, offset - active.offset);
    const macros = variant
        ? [...(variant.macros ?? [])].filter(([, value]) => value !== unknownMacro).map(([name]) => name)
        : visibleMacros([...sharedSources, activePrefix]);
    for (const name of macros)
        items.set(name, {name, kind: 'macro', detail: 'HLSL macro'});
    if (!undef) {
        for (const name of variant?.keywords ?? declaredShaderKeywords([...sharedSources, active.text])) {
            if (!items.has(name)) items.set(name, {name, kind: 'keyword', detail: 'Unity shader keyword'});
        }
    }
    if (condition) {
        for (const name of compilerMacroNames) {
            if (!items.has(name)) items.set(name, {name, kind: 'macro', detail: 'Unity compiler macro'});
        }
    }
    return {items: [...items.values()], useLanguageKeywords: !condition && !undef};
}
