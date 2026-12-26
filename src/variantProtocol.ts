import type { Position, Range } from 'vscode-languageserver-types';
import type { FilteredVariantGroup } from './variantGroups';
import type { VariantCombinationCount } from './variantCombinations';
import type { GraphicsApi, PlatformClass, ShaderStage, VariantEnvironment } from './variantEnvironment';

export const variantRequests = {
    passes: 'unityShaderAda/passContexts',
    selectPass: 'unityShaderAda/selectPass',
    computeKernels: 'unityShaderAda/computeKernels',
    selectComputeKernel: 'unityShaderAda/selectComputeKernel',
    state: 'unityShaderAda/variantState',
    selectVariant: 'unityShaderAda/selectVariant',
    selectTarget: 'unityShaderAda/selectVariantTarget',
    selectMaterial: 'unityShaderAda/selectMaterialVariant',
};

export interface ShaderLocation {
    uri: string;
    position: Position;
}

export interface PassOption {
    id: string;
    label: string;
    passName?: string;
    kernelName?: string;
    shaderUri: string;
}

export interface VariantState {
    pass?: PassOption;
    groups: FilteredVariantGroup[];
    origins?: Record<string, {uri: string; line?: number}>;
    incomplete?: boolean;
    combinations?: VariantCombinationCount;
    selections: Record<string, string>;
    analyzing: boolean;
    reachable: boolean;
    inactive: Range[];
    target?: VariantEnvironment;
}

export interface VariantTargetSelection {
    graphicsApi?: GraphicsApi | null;
    stage?: ShaderStage | null;
    platformClass?: PlatformClass | null;
}
