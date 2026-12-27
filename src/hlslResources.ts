import type {HlslMemberType} from './hlslMemberBindings';
import {hlslNumericShape} from './hlslNumericTypes';

type TextureKind = keyof typeof textureMethods;
type ResourceKind = TextureKind | 'StructuredBuffer' | 'RWStructuredBuffer';

export function hlslResourceType(type: string): {kind: ResourceKind; element: string} | undefined {
    const match = /^(\w+)<(.+)>$/.exec(type);
    const kind = match?.[1] ?? type;
    if (isTextureKind(kind)) return {kind, element: match?.[2] ?? 'float4'};
    if (match && (kind === 'StructuredBuffer' || kind === 'RWStructuredBuffer')) return {kind, element: match[2]};
}

export function hlslStructuredBuffer(type: string) {
    const resource = hlslResourceType(type);
    return resource && !isTextureKind(resource.kind) ? resource : undefined;
}

interface ResourceParameter {
    type: string;
    name: string;
    output?: boolean;
    documentation?: string;
}

const offset = {type: 'int2', name: 'offset'};
const status = {type: 'uint', name: 'status', output: true};
const clampOptions = [offset, {type: 'float', name: 'clamp'}, status];

function textureSignatures(array: boolean) {
    const sampleInputs = [{type: 'SamplerState', name: 'sampler'}, {type: array ? 'float3' : 'float2', name: 'location',
        documentation: array ? 'UV coordinates followed by the array slice.' : 'UV coordinates.'}];
    const texel = {type: array ? 'int4' : 'int3', name: 'location',
        documentation: array ? 'Texel X, texel Y, array slice, and mip level.' : 'Texel X, texel Y, and mip level.'};
    return {
        Sample: {required: 2, parameters: [...sampleInputs, ...clampOptions]},
        SampleLevel: {required: 3, parameters: [...sampleInputs, {type: 'float', name: 'lod',
            documentation: 'The mip level to sample.'}, offset, status]},
        SampleGrad: {required: 4, parameters: [...sampleInputs, {type: 'float2', name: 'ddx',
            documentation: 'The change in UV coordinates per screen-space X step.'}, {type: 'float2', name: 'ddy',
            documentation: 'The change in UV coordinates per screen-space Y step.'}, ...clampOptions]},
        Load: {required: 1, parameters: [texel, offset, status]}
    } satisfies Record<string, {required: number; parameters: ResourceParameter[]}>;
}

const textureMethods = {Texture2D: textureSignatures(false), Texture2DArray: textureSignatures(true)};
export const hlslTextureTypes: readonly string[] = Object.keys(textureMethods);
export const hlslTextureMethodNames: readonly string[] = Object.keys(textureMethods.Texture2D);

function isTextureKind(kind: string): kind is TextureKind {
    return Object.hasOwn(textureMethods, kind);
}

export function hlslResourceMethods(type: string) {
    const resource = hlslResourceType(type);
    return resource && isTextureKind(resource.kind) ? hlslTextureMethodNames : [];
}

export function hlslResourceMethod(receiver: HlslMemberType, name: string) {
    const resource = hlslResourceType(receiver.type);
    if (!resource || !isTextureKind(resource.kind)) return;
    const methods = textureMethods[resource.kind];
    if (!Object.hasOwn(methods, name)) return;
    const method = methods[name as keyof typeof methods];
    const parameters: readonly ResourceParameter[] = method.parameters;
    return {kind: resource.kind, parameters, required: method.required, element: receiver.resourceElement ?? {type: resource.element},
        elementLabel: resource.element};
}

export function hlslResourceParameterLabel(parameter: ResourceParameter) {
    return (parameter.output ? 'out ' : '') + parameter.type + ' ' + parameter.name;
}

/** Report only rejections that can be established from the receiver and actual argument. */
export function hlslResourceArgumentMismatch(parameter: ResourceParameter, actual: HlslMemberType | undefined, literal: boolean) {
    if (parameter.output) return literal ? 'The status argument must be writable.' : undefined;
    if (!actual || actual.type === parameter.type) return;
    const source = hlslNumericShape(actual.type);
    const knownObject = Boolean(actual.declaration || hlslResourceType(actual.type) || /\[[^\]]*\]$/.test(actual.type));
    const sampler = /^(?:SamplerState|SamplerComparisonState)$/.test(actual.type);
    const expected = hlslNumericShape(parameter.type);
    const smallerVector = source?.kind === 'vector' && expected && source.columns < expected.columns;
    if (knownObject || sampler || (expected ? smallerVector : source))
        return `Argument '${parameter.name}' requires ${parameter.type}.`;
}
