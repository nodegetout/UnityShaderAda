import {withoutComments, type Segment} from './shader';
import {readVariantGroups, variantGroupState, type FilteredVariantGroup, type VariantSelections} from './variantGroups';

export interface VariantKeywordToken {
    name: string;
    start: number;
    end: number;
    groupId?: string;
}

export type VariantKeywordStatus = 'enabled' | 'implicit' | 'disabled' | 'suppressed' | 'stripped';

const priority: readonly VariantKeywordStatus[] = ['enabled', 'implicit', 'suppressed', 'disabled', 'stripped'];

export function variantKeywordTokens(segments: readonly Segment[]) {
    const tokens: VariantKeywordToken[] = [];
    for (const segment of segments) {
        const original = segment.text.replace(/\\(?:\r\n|\r|\n)/g, splice => ' '.repeat(splice.length));
        const text = withoutComments(original).replace(/"(?:\\.|[^"\\\r\n])*"/g, match => ' '.repeat(match.length));
        for (const match of text.matchAll(/^[ \t]*#[ \t]*(pragma|if|ifdef|ifndef|elif)\b([^\r\n]*)/gm)) {
            const [, directive, contents] = match;
            const words = [...contents.matchAll(/[A-Za-z_]\w*/g)];
            const offset = segment.offset + match.index + match[0].length - contents.length;
            const group = directive === 'pragma' ? readVariantGroups([match[0]])[0] : undefined;
            if (directive === 'pragma' && !group) continue;
            for (const token of group ? words.slice(1) : words) {
                const name = token[0];
                if (group ? !group.keywords.includes(name) : name === 'defined') continue;
                const start = offset + token.index;
                tokens.push({name, start, end: start + name.length, ...(group ? {groupId: group.id} : {})});
            }
        }
    }
    return tokens;
}

export function variantKeywordGroups(token: VariantKeywordToken, groups: readonly FilteredVariantGroup[]) {
    return groups.filter(group => (!token.groupId || token.groupId === group.id) &&
        (group.keywords.includes(token.name) || group.removedKeywords.includes(token.name)));
}

export function variantKeywordStatus(token: VariantKeywordToken, groups: readonly FilteredVariantGroup[], selections: VariantSelections) {
    const statuses = variantKeywordGroups(token, groups).map((group): VariantKeywordStatus => {
        if (group.removedKeywords.includes(token.name)) return 'stripped';
        const state = variantGroupState(group, selections[group.id]);
        if (state.active === token.name) return state.implicit ? 'implicit' : 'enabled';
        return state.suppressed.includes(token.name) ? 'suppressed' : 'disabled';
    });
    return priority.find(status => statuses.includes(status));
}
