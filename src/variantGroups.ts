import { withoutComments } from './shader';

export interface VariantGroup {
    id: string;
    keywords: string[];
    allowsNone: boolean;
    pragma: string;
}

const variantPragma = /^(?:shader_feature|multi_compile)(?:_local)?(?:_(?:vertex|fragment|hull|domain|geometry|raytracing))?$/;

export function readVariantGroups(sources: readonly string[]): VariantGroup[] {
    const groups = new Map<string, VariantGroup>();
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
                const [pragma, ...tokens] = argumentsText.trim().split(/\s+/);
                // Unity-defined shorthand pragmas such as multi_compile_fog
                // have implicit keywords and are outside this explicit catalog.
                if (!variantPragma.test(pragma) || !tokens.every(token => /^[A-Za-z_]\w*$/.test(token))) continue;
                const keywords = [...new Set(tokens.filter(token => !/^_+$/.test(token)))];
                if (!keywords.length) continue;
                const allowsNone = tokens.some(token => /^_+$/.test(token))
                    || (pragma.startsWith('shader_feature') && tokens.length === 1);
                const id = JSON.stringify([pragma, [...keywords].sort(), allowsNone]);
                if (!groups.has(id)) groups.set(id, {id, keywords, allowsNone, pragma});
            }
        }
    }
    return [...groups.values()];
}

export function selectedVariantMacros(groups: readonly VariantGroup[],
    selections: Readonly<Record<string, string>>): Map<string, string> {
    const macros = new Map<string, string>();
    for (const group of groups) {
        const selection = selections[group.id];
        const keyword = group.keywords.includes(selection) ? selection : group.allowsNone ? '' : group.keywords[0];
        if (keyword) macros.set(keyword, '1');
    }
    return macros;
}

export function materialVariantSelections(groups: readonly VariantGroup[], enabled: readonly string[]) {
    const keywords = new Set(enabled);
    const selections: Record<string, string> = {};
    const unresolved: string[] = [];
    for (const group of groups) {
        const active = group.keywords.filter(keyword => keywords.has(keyword));
        if (active.length > 1 || (!active.length && !group.allowsNone)) {
            unresolved.push(group.keywords.join(' / '));
        } else {
            selections[group.id] = active[0] ?? '';
        }
    }
    return {selections, unresolved};
}
