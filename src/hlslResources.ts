import type {HlslMemberType} from './hlslMemberBindings';
import {hlslNumericShape} from './hlslNumericTypes';

type ResourceKind = 'Texture2D' | 'StructuredBuffer' | 'RWStructuredBuffer';

export function hlslResourceType(type: string): {kind: ResourceKind; element: string} | undefined {
    if (type === 'Texture2D') return {kind: 'Texture2D', element: 'float4'};
    const match = /^(Texture2D|StructuredBuffer|RWStructuredBuffer)<(.+)>$/.exec(type);
    if (match) return {kind: match[1] as ResourceKind, element: match[2]};
}

interface ResourceParameter {
    type: string;
    name: string;
    output?: boolean;
}

const offset = {type: 'int2', name: 'offset'};
const status = {type: 'uint', name: 'status', output: true};
const textureMethods = {
    Sample: {required: 2, parameters: [{type: 'SamplerState', name: 'sampler'}, {type: 'float2', name: 'location'},
        offset, {type: 'float', name: 'clamp'}, status]},
    Load: {required: 1, parameters: [{type: 'int3', name: 'location'}, offset, status]}
} satisfies Record<string, {required: number; parameters: ResourceParameter[]}>;

export function hlslResourceMethods(type: string) {
    return hlslResourceType(type)?.kind === 'Texture2D' ? Object.keys(textureMethods) : [];
}

export function hlslResourceMethod(receiver: HlslMemberType, name: string) {
    const resource = hlslResourceType(receiver.type);
    if (resource?.kind !== 'Texture2D' || !Object.hasOwn(textureMethods, name)) return;
    const method = textureMethods[name as keyof typeof textureMethods];
    const parameters: readonly ResourceParameter[] = method.parameters;
    return {parameters, required: method.required, element: receiver.resourceElement ?? {type: resource.element},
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
