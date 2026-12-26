import { readVariantGroups } from './variantGroups';

export function declaredShaderKeywords(sources: readonly string[]): string[] {
    return [...new Set(readVariantGroups(sources).flatMap(group => group.keywords))];
}
