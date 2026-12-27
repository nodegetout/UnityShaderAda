import {withoutComments, type Segment} from './shader';
import {readVariantGroups, variantGroupState, type FilteredVariantGroup, type VariantSelections} from './variantGroups';
import {keywordStageVisibility, type VariantEnvironment} from './variantEnvironment';

export interface VariantKeywordToken {
    name: string;
    start: number;
    end: number;
    groupId?: string;
}

export type VariantKeywordStatus = 'enabled' | 'implicit' | 'disabled' | 'suppressed' | 'stripped' | 'outside-stage' | 'stage-dependent';

const priority: readonly VariantKeywordStatus[] =
    ['enabled', 'implicit', 'stage-dependent', 'outside-stage', 'suppressed', 'disabled', 'stripped'];

export function variantKeywordTokens(segments: readonly Segment[]) {
    const tokens: VariantKeywordToken[] = [];
    for (const segment of segments) {
        const splices: {index: number; removed: number}[] = [];
        let removed = 0;
        const original = segment.text.replace(/\\(?:\r\n|\r|\n)/g, (splice, index: number) => {
            const logicalIndex = index - removed;
            removed += splice.length;
            splices.push({index: logicalIndex, removed});
            return '';
        });
        let next = 0;
        let skipped = 0;
        const physical = (index: number) => {
            while (next < splices.length && splices[next].index <= index) skipped = splices[next++].removed;
            return segment.offset + index + skipped;
        };
        const text = withoutComments(original).replace(/"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/g,
            match => ' '.repeat(match.length));
        for (const match of text.matchAll(/^[ \t]*#[ \t]*(pragma|if|ifdef|ifndef|elif)\b([^\r\n]*)/gm)) {
            const [, directive, contents] = match;
            const words = [...contents.matchAll(/(?<!\w)[A-Za-z_]\w*/g)];
            const offset = match.index + match[0].length - contents.length;
            const group = directive === 'pragma' ? readVariantGroups([match[0]])[0] : undefined;
            if (directive === 'pragma' && !group) continue;
            for (const token of group ? words.slice(1) : words) {
                const name = token[0];
                if (group ? !group.keywords.includes(name) : name === 'defined') continue;
                const start = physical(offset + token.index);
                const end = physical(offset + token.index + name.length - 1) + 1;
                tokens.push({name, start, end, ...(group ? {groupId: group.id} : {})});
            }
        }
    }
    return tokens;
}

export function variantKeywordGroups(token: VariantKeywordToken, groups: readonly FilteredVariantGroup[]) {
    return groups.filter(group => (!token.groupId || token.groupId === group.id) &&
        (group.keywords.includes(token.name) || group.removedKeywords.includes(token.name)));
}

export function variantKeywordStatus(token: VariantKeywordToken, groups: readonly FilteredVariantGroup[], selections: VariantSelections,
    environment?: VariantEnvironment, editorVersion?: string) {
    const statuses = variantKeywordGroups(token, groups).map((group): VariantKeywordStatus => {
        if (group.removedKeywords.includes(token.name)) return 'stripped';
        const state = variantGroupState(group, selections[group.id]);
        if (state.active === token.name) {
            const visible = environment ? keywordStageVisibility(group.pragma, environment, editorVersion) : true;
            if (visible !== true) return visible === false ? 'outside-stage' : 'stage-dependent';
            return state.implicit ? 'implicit' : 'enabled';
        }
        return state.suppressed.includes(token.name) ? 'suppressed' : 'disabled';
    });
    return priority.find(status => statuses.includes(status));
}
