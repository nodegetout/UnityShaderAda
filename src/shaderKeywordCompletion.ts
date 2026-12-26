import { withoutComments } from './shader';

const variantPragma = /^(?:shader_feature|multi_compile)(?:_local)?(?:_(?:vertex|fragment|hull|domain|geometry|raytracing))?$/;

export function declaredShaderKeywords(sources: readonly string[]): string[] {
    const names = new Set<string>();
    let conditionalDepth = 0;
    for (const source of sources) {
        const logicalLines = withoutComments(source.replace(/\\\r?\n/g, ''));
        for (const line of logicalLines.split(/\r?\n/)) {
            const directive = /^[ \t]*#[ \t]*(\w+)\b(.*)$/.exec(line);
            if (!directive) continue;
            const [, name, argumentsText] = directive;
            if (name === 'if' || name === 'ifdef' || name === 'ifndef') {
                conditionalDepth++;
            } else if (name === 'endif') {
                conditionalDepth = Math.max(conditionalDepth - 1, 0);
            } else if (!conditionalDepth && name === 'pragma') {
                const [pragma, ...keywords] = argumentsText.trim().split(/\s+/);
                if (!variantPragma.test(pragma)) continue;
                if (!keywords.every(keyword => /^[A-Za-z_]\w*$/.test(keyword))) continue;
                for (const keyword of keywords) {
                    if (!/^_+$/.test(keyword)) names.add(keyword);
                }
            }
        }
    }
    return [...names];
}
