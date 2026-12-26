import { withoutComments } from './shader';

export interface VariantGroup {
    id: string;
    keywords: string[];
    allowsNone: boolean;
    pragma: string;
}

export interface FilteredVariantGroup extends VariantGroup {
    removedKeywords: string[];
    stripped: boolean;
}

const keywordName = /^[A-Za-z_]\w*$/;
const emptyKeyword = /^_+$/;
const variantPragma = /^(?:shader_feature|multi_compile)(?:_local)?(?:_(?:vertex|fragment|hull|domain|geometry|raytracing))?$/;

export function variantSkipKeywords(pragma: string, tokens: readonly string[]): readonly string[] {
    return pragma === 'skip_variants' && tokens.every(token => keywordName.test(token))
        ? tokens.filter(token => !emptyKeyword.test(token))
        : [];
}

export function readVariantGroups(sources: readonly string[]): VariantGroup[] {
    return readVariantPragmas(sources).groups;
}

export function readVariantPragmas(sources: readonly string[]): {groups: VariantGroup[]; skippedKeywords: string[]} {
    const skippedKeywords = new Set<string>();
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
                if (pragma === 'skip_variants') {
                    for (const keyword of variantSkipKeywords(pragma, tokens)) skippedKeywords.add(keyword);
                    continue;
                }
                // Unity-defined shorthand pragmas such as multi_compile_fog
                // have implicit keywords and are outside this explicit catalog.
                if (!variantPragma.test(pragma) || !tokens.every(token => keywordName.test(token))) continue;
                const keywords = [...new Set(tokens.filter(token => !emptyKeyword.test(token)))];
                if (!keywords.length) continue;
                const allowsNone = tokens.some(token => emptyKeyword.test(token))
                    || (pragma.startsWith('shader_feature') && tokens.length === 1);
                const id = JSON.stringify([pragma, [...keywords].sort(), allowsNone]);
                if (!groups.has(id)) groups.set(id, {id, keywords, allowsNone, pragma});
            }
        }
    }
    return {groups: [...groups.values()], skippedKeywords: [...skippedKeywords]};
}

/** Apply one program's skip list to all its explicit keyword sets, including stage-qualified sets. */
export function applyVariantSkips(groups: readonly VariantGroup[], skippedKeywords: readonly string[]): FilteredVariantGroup[] {
    const skipped = new Set(skippedKeywords);
    return groups.map(group => {
        const keywords = group.keywords.filter(keyword => !skipped.has(keyword));
        const removedKeywords = group.keywords.filter(keyword => skipped.has(keyword));
        const stripped = removedKeywords.length > 0 && keywords.length === 0 && !group.allowsNone;
        return {...group, keywords, removedKeywords, stripped};
    });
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
