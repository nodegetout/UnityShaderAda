import type { FilteredVariantGroup } from './variantGroups';

const productLimit = 10n ** 30n;

export interface VariantCombinationCount {
    /** Cartesian product of known declaration choices, clipped to the calculation limit. */
    declarationProduct: string;
    /** Relationship to distinct keyword combinations in the analyzed program. */
    status: 'exact' | 'upper-bound' | 'incomplete';
    /** The known declaration product is greater than the displayed threshold. */
    capped: boolean;
}

/** Count source-level choices. Unity build-time stripping and stage compilation are outside this model. */
export function countVariantCombinations(
    groups: readonly FilteredVariantGroup[], catalogComplete: boolean,
): VariantCombinationCount {
    const keywords = new Set<string>();
    let product = 1n;
    let capped = false;
    let overlaps = false;
    for (const group of groups) {
        const alternatives = new Set(group.keywords);
        const choices = alternatives.size + Number(group.allowsNone);
        if (!choices) {
            // A later required group can make the product zero even after capping.
            return {declarationProduct: '0', status: catalogComplete ? 'exact' : 'incomplete', capped: false};
        }
        for (const keyword of alternatives) {
            if (keywords.has(keyword)) overlaps = true;
            keywords.add(keyword);
        }
        if (!capped) {
            product *= BigInt(choices);
            if (product > productLimit) {
                product = productLimit;
                capped = true;
            }
        }
    }

    return {
        declarationProduct: product.toString(),
        status: !catalogComplete ? 'incomplete' : overlaps ? 'upper-bound' : 'exact',
        capped,
    };
}
