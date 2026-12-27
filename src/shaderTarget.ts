import {unknownMacro} from './preprocessor';
import {withoutComments} from './shader';
import type {VariantAnalysis} from './variantAnalysis';

export interface ShaderTargetPragma {
    text: string;
    possible?: boolean;
}

const targetPragma = /^[ \t\uFEFF]*#[ \t]*pragma[ \t]+(target|require|geometry|hull|domain)\b([^\r\n]*)/;
const targetLevels = new Map<string, number>([
    ['2.0', 20], ['2.5', 25], ['3.0', 30], ['3.5', 35], ['4.0', 40],
    ['4.5', 45], ['4.6', 45], ['5.0', 50]
]);

export function isShaderTargetPragma(pragma: string) {
    return targetPragma.test(pragma);
}

interface Span {start: number; end: number}

function shaderTargetPragmas(source: string, offset: number, uncertain: readonly Span[]): ShaderTargetPragma[] {
    const logical = withoutComments(source).replace(/\\(?:\r\n|\r|\n)/g, splice => ' '.repeat(splice.length));
    const declarations: ShaderTargetPragma[] = [];
    for (const line of logical.matchAll(/[^\r\n]+/g)) {
        if (!isShaderTargetPragma(line[0])) continue;
        const start = offset + line.index;
        const end = start + line[0].length;
        declarations.push(uncertain.some(range => range.start < end && start < range.end)
            ? {text: line[0], possible: true}
            : {text: line[0]});
    }
    return declarations;
}

export function analyzedShaderTargetPragmas(analysis: VariantAnalysis): ShaderTargetPragma[] {
    return analysis.sources.flatMap(source => source.pragmas ? source.segments.flatMap(segment =>
        shaderTargetPragmas(segment.text, segment.offset, source.uncertain)) : []);
}

export function staticShaderTargetPragmas(sources: readonly string[]): ShaderTargetPragma[] {
    return sources.flatMap(source => shaderTargetPragmas(source, 0, []));
}

function selected(keywords: readonly string[], macros: ReadonlyMap<string, string>) {
    if (!keywords.length) return true;
    let unknown = false;
    for (const keyword of keywords) {
        const macro = macros.get(keyword);
        if (macro === unknownMacro) unknown = true;
        else if (macro !== undefined) return true;
    }
    return unknown ? undefined : false;
}

const features = new Map<number, string[]>([
    [25, ['derivatives']],
    [30, ['interpolators10', 'samplelod', 'fragcoord']],
    [35, ['interpolators15', 'mrt4', 'integers', '2darray', 'instancing']],
    [40, ['geometry']],
    [45, ['compute', 'randomwrite', 'msaatex']],
    [50, ['compute', 'randomwrite', 'msaatex', 'tesshw', 'tessellation']]
]);

function levelFeatures(target: number): Set<string> {
    const previous = target === 45 ? 35 : target === 50 ? 40 : target - 5;
    const result = target >= 25 ? levelFeatures(previous) : new Set<string>();
    for (const feature of features.get(target) ?? []) result.add(feature);
    return result;
}

// The compiler promotes this macro for compute and MSAA texture support.
const target45Requirements = new Set(['compute', 'msaatex']);
const verifiedNeutralRequirements = ['integers', 'randomwrite', 'mrt8', 'tessellation', 'geometry'];

export function shaderTargetMacro(pragmas: readonly ShaderTargetPragma[], keywords: ReadonlyMap<string, string>,
    compute = false): string | undefined {
    // Unity's Compute compiler does not supply SHADER_TARGET.
    if (compute) return;
    let level: number | undefined;
    const possibleLevels = new Set<number>();
    const requirements = new Set<string>();
    const possibleRequirements = new Set<string>();
    for (const {text, possible} of pragmas) {
        const match = targetPragma.exec(withoutComments(text));
        if (!match) continue;
        const [, directive, raw] = match;
        const args = raw.trim();
        if (directive === 'target') {
            const [model, ...names] = args.split(/[ \t]+/);
            const target = targetLevels.get(model);
            if (target === undefined || names.some(name => !/^[A-Za-z_]\w*$/.test(name))) return;
            const active = selected(names, keywords);
            if (active === false) continue;
            if (possible || active === undefined) possibleLevels.add(target);
            else level = Math.max(level ?? target, target);
        } else if (directive === 'require') {
            const parts = args.split(':');
            const required = parts[0].trim().split(/[ \t]+/);
            const names = parts[1]?.trim().split(/[ \t]+/) ?? [];
            if (parts.length > 2 || required.some(name => !/^\w+$/.test(name)) ||
                names.some(name => !/^[A-Za-z_]\w*$/.test(name))) return;
            const active = selected(names, keywords);
            if (active === false) continue;
            const applies = possible || active === undefined ? possibleRequirements : requirements;
            for (const feature of required) applies.add(feature === 'uav' ? 'randomwrite' : feature);
        } else {
            // A geometry or tessellation stage may raise the compiler's target.
            return;
        }
    }
    const floor = [...requirements].some(feature => target45Requirements.has(feature)) ? 45 : 0;
    const target = Math.max(floor, level ?? 25);
    if ([...possibleLevels].some(candidate => Math.max(floor, level ?? candidate, candidate) !== target)) return;
    if (target < 45 && [...possibleRequirements].some(feature => target45Requirements.has(feature))) return;
    const available = levelFeatures(target);
    for (const feature of verifiedNeutralRequirements) available.add(feature);
    if ([...requirements, ...possibleRequirements].some(feature => !available.has(feature))) return;
    return String(target);
}
