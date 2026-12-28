import { unknownMacro } from './preprocessor';

export const graphicsApis = ['d3d11', 'glcore', 'gles3', 'metal', 'vulkan'] as const;
export const shaderStages = ['vertex', 'fragment', 'compute', 'geometry', 'hull', 'domain'] as const;
export const platformClasses = ['desktop', 'mobile'] as const;

export type GraphicsApi = typeof graphicsApis[number];
export const graphicsApiLabels: Record<GraphicsApi, string> = {
    d3d11: 'Direct3D 11', glcore: 'OpenGL Core', gles3: 'OpenGL ES 3', metal: 'Metal', vulkan: 'Vulkan'
};
export type ShaderStage = typeof shaderStages[number];
export type PlatformClass = typeof platformClasses[number];

export type ShaderPrecisionModel = 'platformDefault' | 'unified';
export type HlslHalfType = 'float' | 'min16float' | 'half';
const precisionMacro = 'UNITY_UNIFIED_SHADER_PRECISION_MODEL';

export function unityShaderPrecisionModel(settings: string | undefined) {
    const match = /^  shaderPrecisionModel:[ \t]*([01])[ \t]*\r?$/m.exec(settings ?? '');
    return match?.[1] === '1' ? 'unified' as const : match?.[1] === '0' ? 'platformDefault' as const : undefined;
}

export interface VariantEnvironment {
    graphicsApi?: GraphicsApi;
    stage?: ShaderStage;
    platformClass?: PlatformClass;
    shaderPrecisionModel?: ShaderPrecisionModel;
}

const stageSuffix = /_(vertex|fragment|hull|domain|geometry|raytracing)$/;
const metalVertexStages = new Set(['vertex', 'hull', 'domain']);

// https://docs.unity3d.com/2022.3/Documentation/Manual/SL-MultipleProgramVariants.html
export function keywordStageVisibility(pragma: string, environment: VariantEnvironment, editorVersion?: string) {
    const suffix = stageSuffix.exec(pragma)?.[1];
    if (!suffix) return true;
    if (editorVersion && /^(?:201[0-9]|2020\.[0-2])\./.test(editorVersion)) return undefined;
    const {graphicsApi, stage} = environment;
    if (stage === 'compute') return undefined;
    if (graphicsApi === 'glcore' || graphicsApi === 'gles3' || graphicsApi === 'vulkan') return true;
    if (graphicsApi === 'metal' && (suffix === 'geometry' || suffix === 'raytracing')) return true;
    if (!stage) return undefined;
    if (stage === suffix) return true;
    if (!graphicsApi) return undefined;
    return graphicsApi === 'metal' && metalVertexStages.has(stage) && metalVertexStages.has(suffix);
}

const apiMacros: Record<GraphicsApi, string> = {
    d3d11: 'SHADER_API_D3D11',
    glcore: 'SHADER_API_GLCORE',
    gles3: 'SHADER_API_GLES3',
    metal: 'SHADER_API_METAL',
    vulkan: 'SHADER_API_VULKAN'
};

const stageMacros: Record<ShaderStage, string> = {
    vertex: 'SHADER_STAGE_VERTEX',
    fragment: 'SHADER_STAGE_FRAGMENT',
    compute: 'SHADER_STAGE_COMPUTE',
    geometry: 'SHADER_STAGE_GEOMETRY',
    hull: 'SHADER_STAGE_HULL',
    domain: 'SHADER_STAGE_DOMAIN',
};

// https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Rendering.BuiltinShaderDefine.html
const platformMacros: Record<PlatformClass, string> = {
    desktop: 'SHADER_API_DESKTOP',
    mobile: 'SHADER_API_MOBILE',
};

// BuiltinShaderDefine supplies these independently of the explicit keyword selection.
// https://docs.unity.com/en-us/engine/6000.0/script-reference/unityengine/rendering/builtinshaderdefine
export const compilerMacroNames: ReadonlySet<string> = new Set([
    ...Object.values(apiMacros), ...Object.values(stageMacros), ...Object.values(platformMacros),
    'SHADER_TARGET', 'UNITY_VERSION', 'UNITY_EDITOR', 'UNITY_REVERSED_Z', 'UNITY_UV_STARTS_AT_TOP',
    'UNITY_NEAR_CLIP_VALUE', 'UNITY_COLORSPACE_GAMMA', 'UNITY_ASTC_NORMALMAP_ENCODING',
    'UNITY_ENABLE_DETAIL_NORMALMAP', 'UNITY_ENABLE_REFLECTION_BUFFERS', 'UNITY_ENABLE_NATIVE_SHADOW_LOOKUPS',
    'UNITY_FRAMEBUFFER_FETCH_AVAILABLE', 'UNITY_HARDWARE_TIER1', 'UNITY_HARDWARE_TIER2', 'UNITY_HARDWARE_TIER3',
    'UNITY_LIGHT_PROBE_PROXY_VOLUME', 'UNITY_LIGHTMAP_FULL_HDR', 'UNITY_LIGHTMAP_DLDR_ENCODING', 'UNITY_LIGHTMAP_RGBM_ENCODING',
    'UNITY_METAL_SHADOWS_USE_POINT_FILTERING', 'UNITY_NEEDS_RENDERPASS_FBFETCH_FALLBACK',
    'UNITY_NO_RGBM', 'UNITY_NO_DXT5nm', 'UNITY_NO_SCREENSPACE_SHADOWS',
    'UNITY_PBS_USE_BRDF1', 'UNITY_PBS_USE_BRDF2', 'UNITY_PBS_USE_BRDF3', 'UNITY_PLATFORM_SUPPORTS_DEPTH_FETCH',
    'UNITY_PLATFORM_SUPPORTS_WAVE_32', 'UNITY_PLATFORM_SUPPORTS_WAVE_64', 'UNITY_PRETRANSFORM_TO_DISPLAY_ORIENTATION',
    'UNITY_SPECCUBE_BLENDING', 'UNITY_SPECCUBE_BOX_PROJECTION', precisionMacro,
    'UNITY_USE_DITHER_MASK_FOR_ALPHABLENDED_SHADOWS', 'UNITY_VIRTUAL_TEXTURING',
]);

export function isCompilerVariantMacro(name: string): boolean {
    return compilerMacroNames.has(name) || /^(?:SHADER_(?:API|STAGE)_|UNITY_PASS_)/.test(name);
}

// https://docs.unity3d.com/Manual/SL-BuiltinMacros.html
export function variantEnvironmentMacros(environment: VariantEnvironment = {}): Map<string, string> {
    const macros = new Map<string, string>();
    setMacroFamily(macros, apiMacros, environment.graphicsApi);
    setMacroFamily(macros, stageMacros, environment.stage);
    // Metal, for example, spans macOS and iOS.
    setMacroFamily(macros, platformMacros, environment.platformClass);
    if (environment.shaderPrecisionModel === 'unified') macros.set(precisionMacro, '1');
    return macros;
}

function setMacroFamily<T extends string>(macros: Map<string, string>, family: Record<T, string>, choice: T | undefined): void {
    const macro = choice && family[choice];
    if (macro) {
        macros.set(macro, '1');
    } else {
        for (const name of Object.values<string>(family)) macros.set(name, unknownMacro);
    }
}

/** True for exclusive macros whose absence is meaningful with the selected environment. */
export function resolvesVariantMacro(name: string, environment: VariantEnvironment): boolean {
    return (environment.stage === 'compute' && name === 'SHADER_TARGET') ||
        (environment.shaderPrecisionModel !== undefined && name === precisionMacro) ||
        Boolean(environment.graphicsApi && (name === 'SHADER_API_GLES' || Object.values(apiMacros).includes(name))) ||
        Boolean(environment.stage && Object.values(stageMacros).includes(name)) ||
        Boolean(environment.platformClass && Object.values(platformMacros).includes(name));
}
