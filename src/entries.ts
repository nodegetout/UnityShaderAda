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
            for (const pragma of segment.text.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+(?:vertex|fragment)[ \t]+([A-Za-z_]\w*)/gm)) {
                const name = pragma[1];
                const offset = segment.offset + pragma.index! + pragma[0].length - name.length;
                entries.push({name, offset, visible});
            }
        }
    }
    return entries;
}
