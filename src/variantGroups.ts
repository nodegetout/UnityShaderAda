import { withoutComments } from './shader';
import { unknownMacro } from './preprocessor';
import { keywordStageVisibility, type VariantEnvironment } from './variantEnvironment';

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

export type VariantSelections = Readonly<Record<string, string | readonly string[]>>;

const keywordName = /^[A-Za-z_]\w*$/;
const emptyKeyword = /^_+$/;
const variantPragma = /^(?:shader_feature|multi_compile)(?:_local)?(?:_(?:vertex|fragment|hull|domain|geometry|raytracing))?$/;

// Unity's built-in shortcut keywords can vary even when no explicit keyword is selected.
// https://docs.unity3d.com/2021.3/Documentation/Manual/SL-MultipleProgramVariants.html
const lightTypes = ['DIRECTIONAL', 'DIRECTIONAL_COOKIE', 'POINT', 'POINT_COOKIE', 'SPOT'];
const lightmaps = ['DIRLIGHTMAP_COMBINED', 'DYNAMICLIGHTMAP_ON', 'LIGHTMAP_ON', 'LIGHTPROBE_SH'];
const forwardShadows = ['LIGHTMAP_SHADOW_MIXING', 'SHADOWS_CUBE', 'SHADOWS_DEPTH', 'SHADOWS_SCREEN', 'SHADOWS_SHADOWMASK', 'SHADOWS_SOFT'];
const implicitVariantKeywords = new Map<string, readonly string[]>([
    ['multi_compile_fog', ['FOG_EXP', 'FOG_EXP2', 'FOG_LINEAR']],
    ['multi_compile_instancing', ['INSTANCING_ON', 'PROCEDURAL_ON']],
    ['multi_compile_particles', ['SOFTPARTICLES_ON']],
    ['multi_compile_fwdbase', [...lightmaps, 'DIRECTIONAL', 'LIGHTMAP_SHADOW_MIXING', 'SHADOWS_SCREEN', 'SHADOWS_SHADOWMASK']],
    ['multi_compile_fwdbasealpha', [...lightmaps, 'DIRECTIONAL', 'LIGHTMAP_SHADOW_MIXING', 'VERTEXLIGHT_ON']],
    ['multi_compile_fwdadd', lightTypes],
    ['multi_compile_fwdadd_fullshadows', [...lightTypes, ...forwardShadows]],
    ['multi_compile_lightpass', [...lightTypes, ...forwardShadows]],
    ['multi_compile_shadowcaster', ['SHADOWS_CUBE', 'SHADOWS_DEPTH']],
    ['multi_compile_shadowcollector', ['SHADOWS_SINGLE_CASCADE', 'SHADOWS_SPLIT_SPHERES']],
    ['multi_compile_prepassfinal', [...lightmaps, 'SHADOWS_SHADOWMASK', 'UNITY_HDR_ON']],
]);

export function variantSkipKeywords(pragma: string, tokens: readonly string[]): readonly string[] {
    return pragma === 'skip_variants' && tokens.every(token => keywordName.test(token))
        ? tokens.filter(token => !emptyKeyword.test(token))
        : [];
}

export function readVariantGroups(sources: readonly string[]): VariantGroup[] {
    return readVariantPragmas(sources).groups;
}

export function readVariantPragmas(sources: readonly string[]) {
    const skippedKeywords = new Set<string>();
    const implicitKeywords = new Set<string>();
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
            } else if (name === 'pragma') {
                const [pragma, ...tokens] = argumentsText.trim().split(/\s+/);
                for (const keyword of implicitVariantKeywords.get(pragma) ?? []) implicitKeywords.add(keyword);
                if (conditionalDepth) continue;
                if (pragma === 'skip_variants') {
                    for (const keyword of variantSkipKeywords(pragma, tokens)) skippedKeywords.add(keyword);
                    continue;
                }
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
    return {groups: [...groups.values()], skippedKeywords: [...skippedKeywords],
        implicitKeywords: [...implicitKeywords].filter(keyword => !skippedKeywords.has(keyword))};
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

export function variantGroupState(group: VariantGroup, selection?: string | readonly string[]) {
    const requested = new Set(typeof selection === 'string' ? [selection] : selection);
    const enabled = group.keywords.filter(keyword => requested.has(keyword));
    const active = enabled[0] ?? (group.allowsNone ? undefined : group.keywords[0]);
    return {active, enabled, implicit: active !== undefined && !enabled.length, suppressed: enabled.slice(1)};
}

export function selectedVariantMacros(groups: readonly VariantGroup[], selections: VariantSelections,
    environment?: VariantEnvironment, editorVersion?: string): Map<string, string> {
    const macros = new Map<string, string>();
    for (const group of groups) {
        const keyword = variantGroupState(group, selections[group.id]).active;
        if (!keyword) continue;
        const visible = environment ? keywordStageVisibility(group.pragma, environment, editorVersion) : true;
        if (visible === true) macros.set(keyword, '1');
        else if (visible === undefined && !macros.has(keyword)) macros.set(keyword, unknownMacro);
    }
    return macros;
}

export function materialVariantSelections(groups: readonly VariantGroup[], enabled: readonly string[]) {
    const keywords = new Set(enabled);
    const selections: Record<string, string | string[]> = {};
    const unresolved: string[] = [];
    for (const group of groups) {
        const active = group.keywords.filter(keyword => keywords.has(keyword));
        if (!active.length && !group.allowsNone) {
            unresolved.push(group.keywords.join(' / '));
        } else {
            selections[group.id] = active.length > 1 ? active : active[0] ?? '';
        }
    }
    return {selections, unresolved};
}
