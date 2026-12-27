const sample = (kind, probe, setup = '') => ({
    declarations: kind + ' ProbeResource;\nSamplerState ProbePointClampSampler;\nSamplerComparisonState ProbeLinearClampCompareSampler;',
    setup, probe
});
const compute = (kind, probe, setup = '') => ({
    compute: true, declarations: 'struct Payload { float2 value; };\n' + kind + ' ProbeResource;', setup, probe
});

const cases = {
    Bias: sample('Texture2D<float2>', 'return ProbeResource.SampleBias(ProbePointClampSampler, float2(0, 0), 0.5).y;'),
    BiasStatus: sample('Texture2DArray<float2>', 'return ProbeResource.SampleBias(ProbePointClampSampler, float3(0, 0, 0), 0.5, int2(0, 0), 0.0, status).y + status;', 'uint status;'),
    Cmp: sample('Texture2D<float2>', 'return ProbeResource.SampleCmp(ProbeLinearClampCompareSampler, float2(0, 0), 0.5);'),
    CmpStatus: sample('Texture2DArray<float>', 'return ProbeResource.SampleCmp(ProbeLinearClampCompareSampler, float3(0, 0, 0), 0.5, int2(0, 0), 0.0, status) + status;', 'uint status;'),
    CmpSampler: sample('Texture2D<float>', 'return ProbeResource.SampleCmp(ProbePointClampSampler, float2(0, 0), 0.5);'),
    CmpSwizzle: sample('Texture2D<float>', 'return ProbeResource.SampleCmp(ProbeLinearClampCompareSampler, float2(0, 0), 0.5).y;'),
    CmpLevelZero: sample('Texture2D<float>', 'return ProbeResource.SampleCmpLevelZero(ProbeLinearClampCompareSampler, float2(0, 0), 0.5, int2(0, 0), status) + status;', 'uint status;'),
    Gather: sample('Texture2D<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float2(0, 0)).w;'),
    GatherInt: sample('Texture2D<int2>', 'return ProbeResource.Gather(ProbePointClampSampler, float2(0, 0)).w;'),
    GatherUint: sample('Texture2DArray<uint2>', 'return ProbeResource.Gather(ProbePointClampSampler, float3(0, 0, 0), int2(0, 0), status).w + status;', 'uint status;'),
    GatherBadWidth: sample('Texture2DArray<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float2(0, 0)).w;'),
    Dims: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width, height); return width + height;', 'uint width, height;'),
    DimsMixed: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width, height); return width + height;', 'uint width; float height;'),
    DimsInt: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width, height); return width + height;', 'int width, height;'),
    DimsArity: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width, height, levels); return width + height + levels;', 'uint width, height, levels;'),
    DimsVector: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width, height); return width.x + height;', 'float2 width; float height;'),
    DimsExpr: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width + 1, height); return width + height;', 'uint width = 0, height;'),
    DimsReadOnly: sample('Texture2D<float4>', 'ProbeResource.GetDimensions(width, height); return width + height;', 'const uint width = 0; uint height;'),
    DimsMip: sample('Texture2DArray<float4>', 'ProbeResource.GetDimensions(0, width, height, elements, levels); return width + height + elements + levels;', 'float width, height, elements, levels;'),
    DimsVoid: sample('Texture2D<float4>', 'return ProbeResource.GetDimensions(width, height).x;', 'uint width, height;'),
    CubeSample: sample('TextureCube<float2>', 'return ProbeResource.Sample(ProbePointClampSampler, float3(1, 0, 0)).y;'),
    CubeBias: sample('TextureCube<float2>', 'return ProbeResource.SampleBias(ProbePointClampSampler, float3(1, 0, 0), 0.5, 0, status).y + status;', 'uint status;'),
    CubeLevel: sample('TextureCube<float2>', 'return ProbeResource.SampleLevel(ProbePointClampSampler, float3(1, 0, 0), 0, status).y + status;', 'uint status;'),
    CubeGrad: sample('TextureCube<float2>', 'return ProbeResource.SampleGrad(ProbePointClampSampler, float3(1, 0, 0), float3(1, 0, 0), float3(0, 1, 0)).y;'),
    CubeCmp: sample('TextureCube<float>', 'return ProbeResource.SampleCmp(ProbeLinearClampCompareSampler, float3(1, 0, 0), 0.5, 0.0, status) + status;', 'uint status;'),
    CubeCmpLevelZero: sample('TextureCube<float>', 'return ProbeResource.SampleCmpLevelZero(ProbeLinearClampCompareSampler, float3(1, 0, 0), 0.5, status) + status;', 'uint status;'),
    CubeGather: sample('TextureCube<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float3(1, 0, 0)).w;'),
    CubeGatherStatus: sample('TextureCube<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float3(1, 0, 0), status).w + status;', 'uint status;'),
    CubeGatherOffset: sample('TextureCube<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float3(1, 0, 0), int2(0, 0)).w;'),
    CubeLoad: sample('TextureCube<float2>', 'return ProbeResource.Load(int4(0, 0, 0, 0)).y;'),
    CubeIndex: sample('TextureCube<float2>', 'return ProbeResource[uint3(0, 0, 0)].y;'),
    CubeArraySample: sample('TextureCubeArray<float2>', 'return ProbeResource.Sample(ProbePointClampSampler, float4(1, 0, 0, 0)).y;'),
    CubeArrayGather: sample('TextureCubeArray<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float4(1, 0, 0, 0)).w;'),
    CubeArrayGrad: sample('TextureCubeArray<float2>', 'return ProbeResource.SampleGrad(ProbePointClampSampler, float4(1, 0, 0, 0), float3(1, 0, 0), float3(0, 1, 0)).y;'),
    CubeArrayDims: sample('TextureCubeArray<float2>', 'ProbeResource.GetDimensions(width, height, elements); return width + height + elements;', 'uint width, height, elements;'),
    VolumeCmp: sample('Texture3D<float>', 'return ProbeResource.SampleCmp(ProbeLinearClampCompareSampler, float3(0, 0, 0), 0.5);'),
    VolumeGather: sample('Texture3D<float2>', 'return ProbeResource.Gather(ProbePointClampSampler, float3(0, 0, 0)).w;'),
    VolumeLoad: sample('Texture3D<float2>', 'return ProbeResource.Load(int4(0, 0, 0, 0), int3(0, 0, 0)).y;'),
    VolumeGrad: sample('Texture3D<float2>', 'return ProbeResource.SampleGrad(ProbePointClampSampler, float3(0, 0, 0), float3(1, 0, 0), float3(0, 1, 0), int3(0, 0, 0)).y;'),
    VolumeIndex: sample('Texture3D<float2>', 'return ProbeResource[uint3(0, 0, 0)].y;'),
    Read2DIndex: sample('Texture2D<float2>', 'return ProbeResource[uint2(0, 0)].y;'),
    Read2DIndexScalar: sample('Texture2D<float2>', 'return ProbeResource[0].y;'),
    Read2DIndexWide: sample('Texture2D<float2>', 'return ProbeResource[uint3(0, 0, 0)].y;'),
    Read2DIndexNarrow: sample('Texture2D<float2>', 'return ProbeResource[uint1(0)].y;'),
    Read2DArrayIndex: sample('Texture2DArray<float2>', 'return ProbeResource[uint3(0, 0, 0)].y;'),
    Write2D: compute('RWTexture2D<float2>', 'ProbeResource[id.xy] = float2(1, 2); Output[0] = ProbeResource.Load(id.xy).y;'),
    Write2DWideLoad: compute('RWTexture2D<float2>', 'Output[0] = ProbeResource.Load(int3(0, 0, 0)).y;'),
    Write2DStatus: compute('RWTexture2D<float2>', 'Output[0] = ProbeResource.Load(int2(0, 0), status).y + status;', 'uint status;'),
    Write2DWidth: compute('RWTexture2D<float2>', 'Output[0] = ProbeResource[uint1(0)].y;'),
    Write2DScalar: compute('RWTexture2D<float2>', 'Output[0] = ProbeResource[0].y;'),
    Write2DSample: compute('RWTexture2D<float2>', 'Output[0] = ProbeResource.SampleLevel(ProbePointClampSampler, float2(0, 0), 0).y;'),
    Write3D: compute('RWTexture3D<float2>', 'ProbeResource[id] = float2(1, 2); ProbeResource.GetDimensions(width, height, depth); Output[0] = ProbeResource.Load(id).y + width + height + depth;', 'uint width, height, depth;'),
    Write2DArray: compute('RWTexture2DArray<float2>', 'ProbeResource[id] = float2(1, 2); ProbeResource.GetDimensions(width, height, elements); Output[0] = ProbeResource.Load(id).y + width + height + elements;', 'uint width, height, elements;'),
    Write1D: compute('RWTexture1D<float2>', 'ProbeResource[id.x] = float2(1, 2); ProbeResource.GetDimensions(width); Output[0] = ProbeResource.Load(id.x).y + width;', 'uint width;'),
    Write1DArray: compute('RWTexture1DArray<float2>', 'ProbeResource[id.xy] = float2(1, 2); ProbeResource.GetDimensions(width, elements); Output[0] = ProbeResource.Load(id.xy).y + width + elements;', 'uint width, elements;'),
    Write2DDimsFloat: compute('RWTexture2D<float2>', 'ProbeResource.GetDimensions(width, height); Output[0] = width + height;', 'float width, height;'),
    BufferLoad: compute('Buffer<float2>', 'Output[0] = ProbeResource.Load(0).y + ProbeResource[0].y;'),
    BufferStatus: compute('Buffer<float2>', 'Output[0] = ProbeResource.Load(0, status).y + status;', 'uint status;'),
    BufferDims: compute('Buffer<float2>', 'ProbeResource.GetDimensions(count); Output[0] = count;', 'uint count;'),
    BufferBadIndex: compute('Buffer<float2>', 'Output[0] = ProbeResource[int2(0, 0)].y;'),
    BufferSingleLaneIndex: compute('Buffer<float2>', 'Output[0] = ProbeResource[int1(0)].y;'),
    RWBufferLoad: compute('RWBuffer<float2>', 'ProbeResource[0] = float2(1, 2); Output[0] = ProbeResource.Load(0).y;'),
    RWBufferStatus: compute('RWBuffer<float2>', 'Output[0] = ProbeResource.Load(0, status).y + status;', 'uint status;'),
    RWBufferDims: compute('RWBuffer<float2>', 'ProbeResource.GetDimensions(count); Output[0] = count;', 'uint count;'),
    StructuredLoad: compute('StructuredBuffer<Payload>', 'Output[0] = ProbeResource.Load(0).value.y;'),
    StructuredStatus: compute('StructuredBuffer<Payload>', 'Output[0] = ProbeResource.Load(0, status).value.y + status;', 'uint status;'),
    StructuredDims: compute('StructuredBuffer<Payload>', 'ProbeResource.GetDimensions(count, stride); Output[0] = count + stride;', 'uint count, stride;'),
    RWStructuredLoad: compute('RWStructuredBuffer<Payload>', 'Output[0] = ProbeResource.Load(0).value.y;'),
    RWStructuredStatus: compute('RWStructuredBuffer<Payload>', 'Output[0] = ProbeResource.Load(0, status).value.y + status;', 'uint status;'),
    RWStructuredIncrement: compute('RWStructuredBuffer<Payload>', 'Output[0] = ProbeResource.IncrementCounter();'),
    RWStructuredDecrement: compute('RWStructuredBuffer<Payload>', 'Output[0] = ProbeResource.DecrementCounter();'),
    RWStructuredDims: compute('RWStructuredBuffer<Payload>', 'ProbeResource.GetDimensions(count, stride); Output[0] = count + stride;', 'uint count, stride;'),
    ByteLoad: compute('ByteAddressBuffer', 'Output[0] = ProbeResource.Load(0) + ProbeResource.Load2(0).y + ProbeResource.Load3(0).z + ProbeResource.Load4(0).w;'),
    ByteStatus: compute('ByteAddressBuffer', 'Output[0] = ProbeResource.Load2(0, status).y + status;', 'uint status;'),
    ByteStatusVector: compute('ByteAddressBuffer', 'Output[0] = ProbeResource.Load2(0, status).y + status.x;', 'uint2 status;'),
    ByteIndex: compute('ByteAddressBuffer', 'Output[0] = ProbeResource[0];'),
    ByteDims: compute('ByteAddressBuffer', 'ProbeResource.GetDimensions(bytes); Output[0] = bytes;', 'uint bytes;'),
    RWByteLoadStore: compute('RWByteAddressBuffer', 'ProbeResource.Store(0, 1); ProbeResource.Store2(4, uint2(1, 2)); ProbeResource.Store3(12, uint3(1, 2, 3)); ProbeResource.Store4(24, uint4(1, 2, 3, 4)); Output[0] = ProbeResource.Load4(24).w;'),
    RWByteStatus: compute('RWByteAddressBuffer', 'Output[0] = ProbeResource.Load2(0, status).y + status;', 'uint status;'),
    RWByteDims: compute('RWByteAddressBuffer', 'ProbeResource.GetDimensions(bytes); Output[0] = bytes;', 'uint bytes;'),
    RWByteStoreWidth: compute('RWByteAddressBuffer', 'ProbeResource.Store4(0, uint2(1, 2)); Output[0] = 1;'),
    RWByteAtomic: compute('RWByteAddressBuffer', 'ProbeResource.InterlockedAdd(0, 1u, prior); ProbeResource.InterlockedCompareExchange(0, 1u, 2u, prior); Output[0] = prior;', 'uint prior;'),
    RWByteAtomicNoOutput: compute('RWByteAddressBuffer', 'ProbeResource.InterlockedAdd(0, 1u); Output[0] = ProbeResource.Load(0);'),
    RWByteAtomics: compute('RWByteAddressBuffer', 'ProbeResource.InterlockedAnd(0, 1u); ProbeResource.InterlockedMax(0, 1u); ProbeResource.InterlockedMin(0, 1u); ProbeResource.InterlockedOr(0, 1u); ProbeResource.InterlockedXor(0, 1u); ProbeResource.InterlockedExchange(0, 1u, prior); Output[0] = prior;', 'uint prior;'),
    RWByteCompareStore: compute('RWByteAddressBuffer', 'ProbeResource.InterlockedCompareStore(0, 1u, 2u); Output[0] = ProbeResource.Load(0);'),
    Append: compute('AppendStructuredBuffer<Payload>', 'ProbeResource.Append(payload); Output[0] = payload.value.y;', 'Payload payload; payload.value = float2(1, 2);'),
    AppendBad: compute('AppendStructuredBuffer<Payload>', 'ProbeResource.Append(float2(1, 2)); Output[0] = 1;'),
    AppendDims: compute('AppendStructuredBuffer<Payload>', 'ProbeResource.GetDimensions(count, stride); Output[0] = count + stride;', 'uint count, stride;'),
    Consume: compute('ConsumeStructuredBuffer<Payload>', 'Output[0] = ProbeResource.Consume().value.y;'),
    ConsumeDims: compute('ConsumeStructuredBuffer<Payload>', 'ProbeResource.GetDimensions(count, stride); Output[0] = count + stride;', 'uint count, stride;')
};

function source(name, {compute, declarations, probe, setup}) {
    if (compute) return `#pragma kernel Probe
${declarations}
SamplerState ProbePointClampSampler;
RWStructuredBuffer<float> Output;
[numthreads(1, 1, 1)]
void Probe(uint3 id : SV_DispatchThreadID) {
    ${setup}
    ${probe} // PROBE
}
`;
    return `Shader "Hidden/UnityShaderAda/ResourceApi/${name}" {
    SubShader { Pass {
        HLSLPROGRAM
        #pragma target 5.0
        #pragma vertex Vert
        #pragma fragment Frag
        ${declarations}
        float4 Vert(float4 position : POSITION) : SV_POSITION { return position; }
        float Frag() : SV_Target {
            ${setup}
            ${probe} // PROBE
        }
        ENDHLSL
    } }
}
`;
}

const hostCases = [
    'Bias', 'Cmp', 'CubeGatherStatus', 'VolumeLoad', 'DimsMip', 'Write2D', 'BufferLoad', 'ByteLoad', 'Consume', 'Append',
    'CmpSampler', 'CmpSwizzle', 'GatherBadWidth', 'DimsExpr', 'DimsReadOnly', 'DimsVector', 'DimsVoid', 'CubeLoad',
    'CubeGatherOffset', 'Read2DIndexWide', 'Write2DScalar', 'ByteIndex', 'RWByteStoreWidth', 'AppendBad'
];

module.exports = {cases, hostCases, source};
