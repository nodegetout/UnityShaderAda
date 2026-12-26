import { unknownMacro } from './preprocessor';

export const graphicsApis = ['d3d11', 'glcore', 'gles3', 'metal', 'vulkan'] as const;
export const shaderStages = ['vertex', 'fragment', 'compute'] as const;

export type GraphicsApi = typeof graphicsApis[number];
export type ShaderStage = typeof shaderStages[number];

export interface VariantEnvironment {
    graphicsApi?: GraphicsApi;
    stage?: ShaderStage;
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
    compute: 'SHADER_STAGE_COMPUTE'
};

// Unity documents these as stage-exclusive. They are not picker options yet.
const otherStageMacros = ['SHADER_STAGE_DOMAIN', 'SHADER_STAGE_HULL', 'SHADER_STAGE_GEOMETRY'];

// https://docs.unity3d.com/Manual/SL-BuiltinMacros.html
export function variantEnvironmentMacros(environment: VariantEnvironment = {}): Map<string, string> {
    const macros = new Map<string, string>();
    const api = environment.graphicsApi && apiMacros[environment.graphicsApi];
    if (api) {
        macros.set(api, '1');
    } else {
        for (const macro of Object.values(apiMacros)) macros.set(macro, unknownMacro);
    }
    const stage = environment.stage && stageMacros[environment.stage];
    if (stage) {
        macros.set(stage, '1');
    } else {
        for (const macro of [...Object.values(stageMacros), ...otherStageMacros]) macros.set(macro, unknownMacro);
    }
    // Graphics API alone does not identify the platform (for example, Metal runs on macOS and iOS).
    macros.set('SHADER_API_MOBILE', unknownMacro);
    return macros;
}

/** True for exclusive macros whose absence is meaningful with the selected environment. */
export function resolvesVariantMacro(name: string, environment: VariantEnvironment): boolean {
    return Boolean(environment.graphicsApi && Object.values(apiMacros).includes(name)) ||
        Boolean(environment.stage && [...Object.values(stageMacros), ...otherStageMacros].includes(name));
}
