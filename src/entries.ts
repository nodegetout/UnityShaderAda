import { scanHlslDirectives } from './hlslFunctionBindings';
import { regions, visibleSegments, Segment } from './shader';

export function shaderEntries(source: string) {
    const entries: { name: string; offset: number; visible: Segment[] }[] = [];
    for (const region of regions(source)) {
        if (!region.program || region.shared) continue;
        const visible = visibleSegments(source, region.start, true);
        // A preprocessor branch or macro can supply an entry that we cannot verify yet.
        if (visible.some(segment => /^[ \t]*#\s*(?:if(?:def|ndef)?|define)\b/m.test(segment.text)))
            continue;
        for (const segment of visible) {
            for (const entry of scanHlslDirectives(segment).entries) {
                if (entry.stage !== 'kernel') entries.push({name: entry.name, offset: entry.start, visible});
            }
        }
    }
    return entries;
}
