import type { Position, Range } from 'vscode-languageserver-types';
import type { FilteredVariantGroup } from './variantGroups';
import type { VariantCombinationCount } from './variantCombinations';
import type { GraphicsApi, PlatformClass, ShaderStage, VariantEnvironment } from './variantEnvironment';
import type { VariantKeywordStatus } from './variantKeywordTokens';
import type { RendererSupport } from './shaderRenderer';

export const configureInactiveBranchCommand = 'unityShaderAda.configureInactiveBranch';
export const setVariantKeywordCommand = 'unityShaderAda.setVariantKeyword';
export const selectVariantTargetCommand = 'unityShaderAda.selectVariantTarget';
export const resetProjectVariantKeywordsCommand = 'unityShaderAda.resetProjectVariantKeywords';

export const variantRequests = {
    passes: 'unityShaderAda/passContexts',
    includeCompileOwner: 'unityShaderAda/includeCompileOwner',
    selectPass: 'unityShaderAda/selectPass',
    computeKernels: 'unityShaderAda/computeKernels',
    selectComputeKernel: 'unityShaderAda/selectComputeKernel',
    state: 'unityShaderAda/variantState',
    selectVariant: 'unityShaderAda/selectVariant',
    selectTarget: 'unityShaderAda/selectVariantTarget',
    selectMaterial: 'unityShaderAda/selectMaterialVariant',
    setKeyword: 'unityShaderAda/setVariantKeyword',
    resetProjectKeywords: 'unityShaderAda/resetProjectVariantKeywords',
};

export interface ShaderLocation {
    uri: string;
    position: Position;
    version?: number;
    passId?: string;
}

export interface VariantBranchLocation extends ShaderLocation {
    version: number;
    passId: string;
    branch: Position;
}

export interface VariantSelection {
    mode?: 'static' | 'default';
    groupId?: string;
    keyword?: string;
}

export interface VariantKeywordChange extends ShaderLocation {
    version: number;
    passId: string;
    groupId: string;
    keyword: string;
    enable: boolean;
    promote?: true;
}

export interface PassOption {
    id: string;
    label: string;
    passName?: string;
    kernelName?: string;
    shaderUri: string;
}

export interface IncludeCompileOwner extends PassOption {
    explicit: boolean;
    sourceSha256: string;
    keywords?: string[];
}

export interface VariantState {
    pass?: PassOption;
    groups: FilteredVariantGroup[];
    origins?: Record<string, {uri: string; line?: number}>;
    incomplete?: boolean;
    combinations?: VariantCombinationCount;
    selections: Record<string, string>;
    analyzing: boolean;
    liveMacros?: [name: string, replacement: string][];
    reachable: boolean;
    rendererSupport?: RendererSupport;
    inactive: Range[];
    inactiveBranches?: Position[];
    keywords?: {range: Range; status: VariantKeywordStatus}[];
    suppressedKeywords?: Record<string, string[]>;
    target?: VariantEnvironment;
}

export interface VariantTargetSelection {
    graphicsApi?: GraphicsApi | null;
    stage?: ShaderStage | null;
    platformClass?: PlatformClass | null;
}
