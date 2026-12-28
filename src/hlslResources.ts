import type {HlslMemberType} from './hlslMemberBindings';
import {hlslNumericShape} from './hlslNumericTypes';

interface ResourceParameter {
    type: string;
    name: string;
    output?: true;
    documentation?: string;
    element?: HlslMemberType;
}

interface ResourceMethod {
    overloads: readonly (readonly ResourceParameter[])[];
    returns: 'element' | 'gather' | 'void' | 'float' | 'float2' | 'float4' | 'uint' | 'uint2' | 'uint3' | 'uint4';
}

interface ResourceIndex {
    type: string;
    name: 'index' | 'location' | 'sampleIndex';
    writable: boolean;
}

interface ResourceDefinition {
    methods: Readonly<Record<string, ResourceMethod>>;
    index?: ResourceIndex;
    multisampled?: true;
    defaultElement?: string;
}

const input = (type: string, name: string, documentation?: string): ResourceParameter => ({type, name, documentation});
const output = (type: string, name: string): ResourceParameter => ({type, name, output: true});
const fixed = (returns: ResourceMethod['returns'], ...parameters: ResourceParameter[]): ResourceMethod =>
    ({returns, overloads: [parameters]});
const optional = (returns: ResourceMethod['returns'], required: ResourceParameter[], extra: ResourceParameter[]): ResourceMethod =>
    ({returns, overloads: [required, ...extra.map((_, index) => [...required, ...extra.slice(0, index + 1)])]});

const sampler = input('SamplerState', 'sampler');
const comparisonSampler = input('SamplerComparisonState', 'sampler');
const status = output('uint', 'status');
const clamp = input('float', 'clamp', 'The minimum mip level to sample.');
const lod = input('float', 'lod', 'The mip level to sample.');
const mipLevel = input('uint', 'mipLevel', 'The mip level to query.');
const texelIndex = input('int', 'location');
const sampleIndex = input('int', 'sampleIndex', 'The zero-based sample index.');
const offset1 = input('int', 'offset');
const offset2 = input('int2', 'offset');
const widthHeight = ['width', 'height'];
const arrayDimensions = ['width', 'height', 'elements'];
const volumeDimensions = ['width', 'height', 'depth'];
const bufferIndex = input('uint', 'index');
const address = input('uint', 'address', 'The byte offset into the buffer.');

function textureDimensions(names: string[], mipmapped: boolean): ResourceMethod {
    const size = (type: string) => names.map(name => output(type, name));
    const overloads = [size('uint'), size('float')];
    if (mipmapped) for (const type of ['uint', 'float'])
        overloads.push([mipLevel, ...size(type), output(type, 'levels')]);
    return {returns: 'void', overloads};
}

function textureIndex(rank: number, writable: boolean): ResourceIndex {
    return {type: rank === 1 ? 'uint' : 'uint' + rank, name: 'location', writable};
}

function sampledTexture(dimensions: string[], location: ResourceParameter, gradient: string,
    texel?: ResourceParameter, offset?: ResourceParameter): ResourceDefinition {
    const cube = !texel;
    const volume = gradient === 'float3' && !cube;
    const offsets = offset ? [offset] : [];
    const sampling = [sampler, location];
    const compare = [comparisonSampler, location, input('float', 'compareValue')];
    const sampleOptions = [...offsets, clamp, status];
    const methods: Record<string, ResourceMethod> = {
        Sample: optional('element', sampling, sampleOptions),
        SampleLevel: optional('element', [...sampling, lod], [...offsets, status]),
        SampleGrad: optional('element', [...sampling, input(gradient, 'ddx',
            'The change in sample coordinates per screen-space X step.'), input(gradient, 'ddy',
            'The change in sample coordinates per screen-space Y step.')], sampleOptions),
        SampleBias: optional('element', [...sampling, input('float', 'bias')], sampleOptions),
        GetDimensions: textureDimensions(dimensions, true)
    };
    if (texel) methods.Load = optional('element', [texel], [...offsets, status]);
    if (!volume) {
        methods.SampleCmp = optional('float', compare, sampleOptions);
        methods.SampleCmpLevelZero = optional('float', compare, [...offsets, status]);
    }
    if (cube || offset === offset2) {
        methods.Gather = optional('gather', sampling, [...offsets, status]);
        methods.GatherCmp = optional('float4', compare, [...offsets, status]);
        const perTexelOffsets = [1, 2, 3, 4].map(index => input('int2', 'offset' + index));
        for (const channel of ['Red', 'Green', 'Blue', 'Alpha']) {
            for (const [name, returns, parameters] of [
                ['Gather' + channel, 'gather', sampling],
                ['GatherCmp' + channel, 'float4', compare]
            ] as const) {
                const method = optional(returns, parameters, [...offsets, status]);
                methods[name] = offset ? {...method, overloads: [...method.overloads,
                    [...parameters, ...perTexelOffsets], [...parameters, ...perTexelOffsets, status]]} : method;
            }
        }
    }
    return {methods, defaultElement: 'float4', index: cube ? undefined : textureIndex(dimensions.length, false)};
}

function writableTexture(dimensions: string[]): ResourceDefinition {
    const index = textureIndex(dimensions.length, true);
    return {index, methods: {
        Load: optional('element', [input(index.type.replace('uint', 'int'), 'location', 'The texel coordinates.')], [status]),
        GetDimensions: textureDimensions(dimensions, false)
    }};
}

function multisampledTexture(dimensions: string[], texel: ResourceParameter): ResourceDefinition {
    return {defaultElement: 'float4', multisampled: true, index: textureIndex(dimensions.length, false), methods: {
        Load: optional('element', [texel, sampleIndex], [offset2, status]),
        GetDimensions: textureDimensions([...dimensions, 'samples'], false),
        GetSamplePosition: fixed('float2', sampleIndex)
    }};
}

const textures = {
    Texture1D: sampledTexture(['width'], input('float', 'location', 'The U coordinate.'),
        'float', input('int2', 'location', 'Texel X and mip level.'), offset1),
    Texture1DArray: sampledTexture(['width', 'elements'], input('float2', 'location', 'The U coordinate and array slice.'),
        'float', input('int3', 'location', 'Texel X, array slice, and mip level.'), offset1),
    Texture2DMS: multisampledTexture(widthHeight, input('int2', 'location', 'Texel X and texel Y.')),
    Texture2DMSArray: multisampledTexture(arrayDimensions, input('int3', 'location', 'Texel X, texel Y, and array slice.')),
    Texture2D: sampledTexture(widthHeight, input('float2', 'location', 'UV coordinates.'),
        'float2', input('int3', 'location', 'Texel X, texel Y, and mip level.'), offset2),
    Texture2DArray: sampledTexture(arrayDimensions, input('float3', 'location', 'UV coordinates followed by the array slice.'),
        'float2', input('int4', 'location', 'Texel X, texel Y, array slice, and mip level.'), offset2),
    Texture3D: sampledTexture(volumeDimensions, input('float3', 'location', 'UVW coordinates.'),
        'float3', input('int4', 'location', 'Texel X, texel Y, texel Z, and mip level.'), input('int3', 'offset')),
    TextureCube: sampledTexture(widthHeight, input('float3', 'location', 'Direction of the sample.'), 'float3'),
    TextureCubeArray: sampledTexture(arrayDimensions,
        input('float4', 'location', 'Direction of the sample followed by the array slice.'), 'float3'),
    RWTexture1D: writableTexture(['width']),
    RWTexture1DArray: writableTexture(['width', 'elements']),
    RWTexture2D: writableTexture(widthHeight),
    RWTexture2DArray: writableTexture(arrayDimensions),
    RWTexture3D: writableTexture(volumeDimensions)
};

const typedBufferDimensions = fixed('void', output('uint', 'elements'));
const structuredDimensions = fixed('void', output('uint', 'elements'), output('uint', 'stride'));
const byteDimensions = fixed('void', output('uint', 'bytes'));
const structuredLoad = optional('element', [bufferIndex], [status]);
const rawLoads = {
    Load: optional('uint', [address], [status]),
    Load2: optional('uint2', [address], [status]),
    Load3: optional('uint3', [address], [status]),
    Load4: optional('uint4', [address], [status]),
    GetDimensions: byteDimensions
};
const atomicValue = input('uint', 'value');
const original = output('uint', 'originalValue');
const atomicOperation = optional('void', [address, atomicValue], [original]);
const buffers: Record<string, ResourceDefinition> = {
    Buffer: {index: {type: 'uint', name: 'index', writable: false}, methods: {
        Load: optional('element', [texelIndex], [status]), GetDimensions: typedBufferDimensions
    }},
    RWBuffer: {index: {type: 'uint', name: 'index', writable: true}, methods: {
        Load: optional('element', [texelIndex], [status]), GetDimensions: typedBufferDimensions
    }},
    StructuredBuffer: {index: {type: 'uint', name: 'index', writable: false}, methods: {
        Load: structuredLoad, GetDimensions: structuredDimensions
    }},
    RWStructuredBuffer: {index: {type: 'uint', name: 'index', writable: true}, methods: {
        Load: structuredLoad, GetDimensions: structuredDimensions,
        IncrementCounter: fixed('uint'), DecrementCounter: fixed('uint')
    }},
    AppendStructuredBuffer: {methods: {Append: fixed('void', input('element', 'value')), GetDimensions: structuredDimensions}},
    ConsumeStructuredBuffer: {methods: {Consume: fixed('element'), GetDimensions: structuredDimensions}},
    ByteAddressBuffer: {defaultElement: 'uint', methods: rawLoads},
    RWByteAddressBuffer: {defaultElement: 'uint', methods: {
        ...rawLoads,
        Store: fixed('void', address, input('uint', 'value')),
        Store2: fixed('void', address, input('uint2', 'value')),
        Store3: fixed('void', address, input('uint3', 'value')),
        Store4: fixed('void', address, input('uint4', 'value')),
        InterlockedAdd: atomicOperation, InterlockedAnd: atomicOperation, InterlockedMax: atomicOperation,
        InterlockedMin: atomicOperation, InterlockedOr: atomicOperation, InterlockedXor: atomicOperation,
        InterlockedExchange: fixed('void', address, atomicValue, original),
        InterlockedCompareExchange: fixed('void', address, input('uint', 'compareValue'), atomicValue, original),
        InterlockedCompareStore: fixed('void', address, input('uint', 'compareValue'), atomicValue)
    }}
};

const resources: Record<string, ResourceDefinition> = {...textures, ...buffers};
const msSampleIndex: ResourceIndex = {type: 'uint', name: 'sampleIndex', writable: false};

export const hlslResourceTypeNames = Object.keys(resources);
export const hlslResourceMethodNames = [...new Set(Object.values(resources).flatMap(resource => Object.keys(resource.methods)))];

const withoutArrayDimensions = (type: string) => type.replace(/(?:\[(?:[A-Za-z_]\w*|\d+)\])+$/, '');

export function hlslRawTypeArgument(word: (index: number) => string, opening: number) {
    if (word(opening - 2) !== '.' || !/^(?:Load|Store)$/.test(word(opening - 1)) || word(opening) !== '<') return;
    let depth = 1;
    let spelling = '';
    for (let index = opening + 1; index <= opening + 24; index++) {
        const token = word(index);
        if (token === '<') depth++;
        else if (token === '>' || token === '>>') {
            depth -= token.length;
            if (depth === 0 && word(index + 1) === '(') {
                const type = spelling + token.slice(1);
                const base = withoutArrayDimensions(type);
                if (/^(?:::)?[A-Za-z_]\w*(?:::[A-Za-z_]\w*)*$/.test(base) || hlslNumericShape(base))
                    return {type, next: index + 1};
                return;
            }
            if (depth <= 0) return;
        } else if (!/^(?:[A-Za-z_]\w*|\d+|::|,|\[|\])$/.test(token)) return;
        spelling += token;
    }
}

export function hlslResourceType(type: string) {
    if (/\]$/.test(type)) return;
    const match = /^(\w+)<(.+)>$/.exec(type);
    const kind = match?.[1] ?? type;
    if (!Object.hasOwn(resources, kind)) return;
    const resource = resources[kind];
    const element = (resource.multisampled ? match?.[2].replace(/,[^<>]+$/, '').trim() : match?.[2]) ??
        resource.defaultElement;
    if (element) return {kind, element};
}

export function hlslResourceSampleMember(type: string) {
    const resource = hlslResourceType(type);
    return resource && resources[resource.kind].multisampled ? 'sample' : undefined;
}

export function hlslResourceIndex(type: string, selector?: HlslMemberType['multisampleSelector']) {
    const resource = hlslResourceType(type);
    const index = resource && (selector === 'sample' ? msSampleIndex : resources[resource.kind].index);
    if (resource && index) return {...index, ...resource};
}

export function hlslResourceMethods(type: string) {
    const resource = hlslResourceType(type);
    return resource ? Object.keys(resources[resource.kind].methods) : [];
}

function gatherReturn(type: string) {
    const base = /^vector<(\w+)(?:,\d+)?>$/.exec(type)?.[1] ?? type.replace(/[1-4]$/, '');
    return hlslNumericShape(type) && hlslNumericShape(base)?.kind === 'scalar' ? {type: base + '4'} : undefined;
}

export function hlslResourceMethod(receiver: HlslMemberType, name: string, typeArgument?: HlslMemberType,
    storeValue?: HlslMemberType) {
    const resource = hlslResourceType(receiver.type);
    if (!resource) return;
    const methods = resources[resource.kind].methods;
    if (!Object.hasOwn(methods, name)) return;
    const raw = resource.kind === 'ByteAddressBuffer' || resource.kind === 'RWByteAddressBuffer';
    if (typeArgument && (!raw || name !== 'Load' && name !== 'Store')) return;
    const canDeduce = storeValue && !hlslResourceType(storeValue.type) &&
        (storeValue.declaration || hlslNumericShape(withoutArrayDimensions(storeValue.type)));
    const deduced = resource.kind === 'RWByteAddressBuffer' && name === 'Store' && canDeduce ? storeValue : undefined;
    const typed = typeArgument ?? deduced;
    const method = typed ? (name === 'Load' ? optional('element', [address], [status]) :
        fixed('void', address, input('element', 'value'))) : methods[name];
    const element = typed ?? receiver.resourceElement ?? {type: resource.element};
    const returns = method.returns === 'element' ? {...element, resourceResult: true as const} :
        method.returns === 'gather' ? gatherReturn(element.type) : {type: method.returns};
    const overloads = method.overloads.map(parameters => parameters.map(parameter =>
        parameter.type === 'element' ? {...parameter, type: element.type, element} : parameter));
    return {kind: resource.kind, overloads, returns,
        returnLabel: (method.returns === 'element' ? element.declaration?.name : undefined) ?? returns?.type ?? 'vector'};
}

const parameterTypeLabel = (parameter: ResourceParameter) => parameter.element?.declaration?.name ?? parameter.type;

export function hlslResourceParameterLabel(parameter: ResourceParameter) {
    return (parameter.output ? 'out ' : '') + parameterTypeLabel(parameter) + ' ' + parameter.name;
}

function nominalMismatch(left: HlslMemberType, right: HlslMemberType) {
    return left.declaration && right.declaration &&
        (left.declaration.uri !== right.declaration.uri || left.declaration.start !== right.declaration.start);
}

function knownObject(value: HlslMemberType) {
    return Boolean(value.declaration || hlslResourceType(value.type) || /\[[^\]]*\]$/.test(value.type));
}

/** Check only argument rejections that can be established from its syntax or resolved type. */
export function hlslResourceArgumentMismatch(parameter: ResourceParameter, actual: HlslMemberType | undefined, nonWritable = false) {
    if (parameter.output && nonWritable) return `The '${parameter.name}' argument must be writable.`;
    if (!actual) return;
    const requirement = `Argument '${parameter.name}' requires ${parameterTypeLabel(parameter)}.`;
    if (parameter.element && nominalMismatch(parameter.element, actual)) return requirement;
    if (actual.type === parameter.type) return;
    const source = hlslNumericShape(actual.type);
    const sampler = /^(?:SamplerState|SamplerComparisonState)$/.test(actual.type);
    const expected = hlslNumericShape(parameter.type);
    if (parameter.output) {
        if (knownObject(actual) || sampler || source && (source.kind === 'matrix' || source.columns > 1))
            return `Argument '${parameter.name}' requires a writable scalar.`;
        return;
    }
    const smallerVector = source?.kind === 'vector' && expected && source.columns < expected.columns;
    if (knownObject(actual) || sampler || (expected ? smallerVector : source)) return requirement;
}

export function hlslResourceIndexMismatch(index: ResourceIndex, actual: HlslMemberType) {
    const shape = hlslNumericShape(actual.type);
    const width = hlslNumericShape(index.type)!.columns;
    if (!shape && !knownObject(actual) && !/^(?:SamplerState|SamplerComparisonState)$/.test(actual.type)) return;
    if (width === 1 ? shape?.kind === 'scalar' : shape?.kind === 'vector' && shape.columns === width) return;
    return width === 1 ? 'This resource requires a scalar index.' :
        `A texel location for this resource must be a ${width}-component vector.`;
}
