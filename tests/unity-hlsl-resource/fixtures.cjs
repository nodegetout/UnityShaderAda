const resourceHeader = `#ifndef ADA_RESOURCE_TYPES_INCLUDED
#define ADA_RESOURCE_TYPES_INCLUDED

struct ProbePayload {
    float tone;
    float3 lanes;
};

Texture2D<float4> ProbeTexture;
SamplerState sampler_ProbeTexture;
SamplerComparisonState ProbeComparisonSampler;
StructuredBuffer<ProbePayload> ProbeBuffer;
RWStructuredBuffer<ProbePayload> ProbeWrite;

#endif
`;

const cases = {
    SampleExact: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25)).r * 255;'},
    SampleVectorTruncation: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float3(0.25, 0.25, 0.75)).r * 255;'},
    SampleScalarBroadcast: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, 0.25).r * 255;'},
    SampleIntegerCoordinates: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, int2(0, 0)).r * 255;'},
    SampleFloat1Coordinates: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float1(0.25)).r * 255;'},
    SampleOffset: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int2(1, 0)).r * 255;'},
    SampleOffsetTruncation: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int3(1, 0, 0)).r * 255;'},
    SampleOffsetBroadcast: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), 0).r * 255;'},
    SampleClamp: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int2(0, 0), 0.0).r * 255;'},
    SampleClampVector: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int2(0, 0), float2(0, 0)).r * 255;'},
    SampleStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int2(0, 0), 0.0, status).r * 255 + (status == 0 ? 0 : 1);'},
    BadSampleStatusLiteral: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int2(0, 0), 0.0, 0u).r * 255;'},
    BadSampleArity: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture).r * 255;'},
    BadSampleSampler: {probe: 'return ProbeTexture.Sample(ProbeComparisonSampler, float2(0.25, 0.25)).r * 255;'},
    BadSampleNumericSampler: {probe: 'return ProbeTexture.Sample(1.0, float2(0.25, 0.25)).r * 255;'},
    BadSampleOffsets: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), ProbeBuffer[0]).r * 255;'},
    BadSampleSwizzle: {probe: 'return ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25)).q * 255;'},
    LoadExact: {probe: 'return ProbeTexture.Load(int3(1, 0, 0)).r * 255;'},
    LoadOffset: {probe: 'return ProbeTexture.Load(int3(0, 0, 0), int2(1, 0)).r * 255;'},
    LoadVectorTruncation: {probe: 'return ProbeTexture.Load(int4(1, 0, 0, 2)).r * 255;'},
    LoadScalarBroadcast: {probe: 'return ProbeTexture.Load(0).r * 255;'},
    LoadFloatingCoordinates: {probe: 'return ProbeTexture.Load(float3(1.75, 0, 0)).r * 255;'},
    LoadInt1Coordinates: {probe: 'return ProbeTexture.Load(int1(0)).r * 255;'},
    LoadReturnAlpha: {probe: 'return ProbeTexture.Load(int3(1, 0, 0)).a * 255;'},
    LoadStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeTexture.Load(int3(1, 0, 0), int2(0, 0), status).r * 255 + (status == 0 ? 0 : 1);'},
    BadLoadStatusLiteral: {probe: 'return ProbeTexture.Load(int3(1, 0, 0), int2(0, 0), 0u).r * 255;'},
    BadLoadArity: {probe: 'return ProbeTexture.Load().r * 255;'},
    BadLoadCoordinates: {probe: 'return ProbeTexture.Load(int2(1, 0)).r * 255;'},
    BadLoadOffsets: {probe: 'return ProbeTexture.Load(int3(0, 0, 0), ProbeBuffer[0]).r * 255;'},
    BadLoadSwizzle: {probe: 'return ProbeTexture.Load(int3(0, 0, 0)).q * 255;'},
    StructuredField: {probe: 'return ProbeBuffer[1].tone;'},
    StructuredFieldSwizzle: {probe: 'return ProbeBuffer[1].lanes.y;'},
    StructuredFloatIndex: {probe: 'return ProbeBuffer[1.75].tone;'},
    StructuredVectorIndex: {probe: 'return ProbeBuffer[int2(0, 1)].tone;'},
    StructuredUnknownField: {probe: 'return ProbeBuffer[1].unknownTone;'},
};

const computeCases = {
    ComputeLoad: {probe: 'Output[0] = (uint)round(ProbeTexture.Load(int3(1, 0, 0), int2(0, 0)).r * 255);'},
    ComputeStructuredField: {probe: 'Output[0] = (uint)ProbeBuffer[1].lanes.y;'},
    ComputeRWWriteRead: {probe: 'ProbeWrite[0].tone = 47; Output[0] = (uint)ProbeWrite[0].tone;'},
    ComputeRWStructWriteRead: {probe: 'ProbePayload payload = ProbeBuffer[1]; ProbeWrite[0] = payload; Output[0] = (uint)ProbeWrite[0].lanes.y;'},
    ComputeRWUnknownField: {probe: 'Output[0] = (uint)ProbeWrite[0].unknownTone;'},
    ComputeRWVectorIndex: {probe: 'Output[0] = (uint)ProbeWrite[int2(0, 1)].tone;'},
};

function shaderSource(name, {setup = '', probe}) {
    return `Shader "Hidden/UnityShaderAda/ResourceMatrix/${name}" {
    Properties { ProbeTexture ("Probe Texture", 2D) = "black" {} }
    SubShader {
        Pass {
            Name "ObserveResource"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 4.5
            #include "ResourceTypes.hlsl"
            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }
            float Probe() {
                ${setup}
                ${probe} // PROBE
            }
            float4 Frag(Varyings input) : SV_Target {
                return float4(Probe() / 255.0, 1, 0, 1);
            }
            ENDHLSL
        }
    }
}
`;
}

function computeSource({probe}) {
    return `#pragma kernel ObserveResource
#include "ResourceTypes.hlsl"
RWStructuredBuffer<uint> Output;

[numthreads(1, 1, 1)]
void ObserveResource(uint3 id : SV_DispatchThreadID) {
    ${probe} // PROBE
}
`;
}

module.exports = {resourceHeader, cases, shaderSource, computeCases, computeSource};
