import { withoutComments } from './shader';

/**
 * Collect macros definitely defined at the cursor without evaluating preprocessor
 * expressions. Segments are supplied in injection order, ending at the cursor.
 */
export function visibleMacros(sources: readonly string[]): string[] {
    const defined = new Set<string>();
    for (const source of sources) {
        let conditionalDepth = 0;
        const logicalLines = withoutComments(source.replace(/\\\r?\n/g, '')).split(/\r?\n/);
        for (const line of logicalLines) {
            const directive = /^\s*#\s*([A-Za-z_]\w*)(?:\s+([A-Za-z_]\w*))?/.exec(line);
            if (!directive) continue;
            const [, kind, name] = directive;
            if (kind === 'if' || kind === 'ifdef' || kind === 'ifndef') {
                conditionalDepth++;
            } else if (kind === 'endif') {
                conditionalDepth = Math.max(0, conditionalDepth - 1);
            } else if (kind === 'undef' && name) {
                // An undef in any branch makes the prior definition uncertain.
                defined.delete(name);
            } else if (kind === 'define' && name && conditionalDepth === 0) {
                defined.add(name);
            }
        }
    }
    return [...defined];
}
