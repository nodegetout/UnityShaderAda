import { unknownMacro } from './preprocessor';

export const graphicsApis = ['d3d11', 'glcore', 'gles3', 'metal', 'vulkan'] as const;
export const shaderStages = ['vertex', 'fragment', 'compute', 'geometry', 'hull', 'domain'] as const;
export const platformClasses = ['desktop', 'mobile'] as const;

export type GraphicsApi = typeof graphicsApis[number];
export type ShaderStage = typeof shaderStages[number];
export type PlatformClass = typeof platformClasses[number];

export interface VariantEnvironment {
    graphicsApi?: GraphicsApi;
    stage?: ShaderStage;
    platformClass?: PlatformClass;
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

// https://docs.unity3d.com/Manual/SL-BuiltinMacros.html
export function variantEnvironmentMacros(environment: VariantEnvironment = {}): Map<string, string> {
    const macros = new Map<string, string>();
    setMacroFamily(macros, apiMacros, environment.graphicsApi);
    setMacroFamily(macros, stageMacros, environment.stage);
    // Metal, for example, spans macOS and iOS.
    setMacroFamily(macros, platformMacros, environment.platformClass);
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
    return Boolean(environment.graphicsApi && Object.values(apiMacros).includes(name)) ||
        Boolean(environment.stage && Object.values(stageMacros).includes(name)) ||
        Boolean(environment.platformClass && Object.values(platformMacros).includes(name));
}
