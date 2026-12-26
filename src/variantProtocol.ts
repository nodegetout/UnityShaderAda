import type { Position, Range } from 'vscode-languageserver-types';
import type { VariantGroup } from './variantGroups';

export const variantRequests = {
    passes: 'unityShaderAda/passContexts',
    selectPass: 'unityShaderAda/selectPass',
    state: 'unityShaderAda/variantState',
    selectVariant: 'unityShaderAda/selectVariant',
};

export interface ShaderLocation {
    uri: string;
    position: Position;
}

export interface PassOption {
    id: string;
    label: string;
    passName?: string;
}

export interface VariantState {
    pass?: PassOption;
    groups: VariantGroup[];
    selections: Record<string, string>;
    analyzing: boolean;
    reachable: boolean;
    inactive: Range[];
}
