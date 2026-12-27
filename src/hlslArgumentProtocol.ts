import type {Position, WorkspaceEdit} from 'vscode-languageserver-types';

export const configureHlslArgumentsCommand = 'unityShaderAda.configureHlslArguments';

export const hlslArgumentRequests = {
    prepare: 'unityShaderAda/prepareHlslArguments',
    configure: 'unityShaderAda/configureHlslArguments'
};

export interface HlslArgumentOrigin {
    uri: string;
    version: number;
    position: Position;
}

export interface HlslArgumentSite {
    uri: string;
    position: Position;
    call: string;
    suggested: string;
}

export interface HlslArgumentChoices {
    fingerprint: string;
    name: string;
    functionName: string;
    type: string;
    sites: HlslArgumentSite[];
}

export interface HlslArgumentRequest {
    origin: HlslArgumentOrigin;
    fingerprint: string;
    values: string[];
}

export type HlslArgumentResult =
    {edit: WorkspaceEdit; sources: {uri: string; version: number | null; digest: string}[]} |
    {message: string; site?: number; stale?: true};
