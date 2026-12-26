import { functionOffset, regions, visibleSegments } from './shader';

// Diagnose only self-contained programs. Includes and preprocessing can supply an
// entry that is absent in the text of the current pass.
export function missingLocalEntries(source: string) {
    const missing: { name: string; offset: number }[] = [];
    for (const region of regions(source)) {
        if (!region.program || region.shared) continue;
        const visible = visibleSegments(source, region.start, true);
        if (visible.some(segment => /^[ \t]*#\s*(?:include(?:_with_pragmas)?|if(?:def|ndef)?|define)\b/m.test(segment.text)))
            continue;
        for (const segment of visible) {
            for (const pragma of segment.text.matchAll(/^[ \t]*#[ \t]*pragma[ \t]+(?:vertex|fragment)[ \t]+([A-Za-z_]\w*)/gm)) {
                const name = pragma[1];
                if (!visible.some(part => functionOffset(part, name) !== undefined)) {
                    missing.push({name, offset: segment.offset + pragma.index! + pragma[0].length - name.length});
                }
            }
        }
    }
    return missing;
}
