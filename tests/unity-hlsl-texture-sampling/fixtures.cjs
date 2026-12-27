const textureHeader = `#ifndef ADA_TEXTURE_SAMPLING_TYPES
#define ADA_TEXTURE_SAMPLING_TYPES
Texture2D<float4> ProbeTexture;
SamplerState sampler_ProbeTexture;
Texture2DArray<float4> ProbeArray;
SamplerState sampler_ProbeArray;
Texture2DArray<float2> ProbeArrayPair;
SamplerState sampler_ProbeArrayPair;
Texture2DArray ProbeBareArray;
SamplerState sampler_ProbeBareArray;
#endif
`;

const cases = {
    LevelExact: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125), 1.0).r * 255;'},
    LevelOffset: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125), 0.0, int2(1, 0)).r * 255;'},
    LevelBroadcastCoordinates: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, 0.125, 1).r * 255;'},
    LevelTruncatedCoordinates: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float3(0.125, 0.125, 1), 1.0).r * 255;'},
    LevelTruncatedLod: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125), float2(1, 2)).r * 255;'},
    LevelStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125), 1.0, int2(0, 0), status).r * 255 + (status == 0 ? 0 : 1);'},
    BadLevelArity: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125)).r * 255;'},
    BadLevelStatusLiteral: {probe: 'return ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125), 1.0, int2(0, 0), 0u).r * 255;'},
    GradExact: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0), float2(0, 0.5)).r * 255;'},
    GradOffset: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0, 0), float2(0, 0), int2(1, 0)).r * 255;'},
    GradScalarBroadcast: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0), 0.0).r * 255;'},
    GradTruncatedWidth: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float3(0.5, 0, 1), float2(0, 0.5)).r * 255;'},
    GradClamp: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0), float2(0, 0.5), int2(0, 0), 0.0).r * 255;'},
    GradStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0), float2(0, 0.5), int2(0, 0), 0.0, status).r * 255 + (status == 0 ? 0 : 1);'},
    BadGradArity: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0)).r * 255;'},
    BadGradWidth: {probe: 'return ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float1(0.5), float2(0, 0.5)).r * 255;'},
    ArraySampleExact: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, float3(0.125, 0.125, 1)).r * 255;'},
    ArraySampleSliceZero: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, float3(0.125, 0.125, 0)).r * 255;'},
    ArraySampleOffset: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, float3(0.125, 0.125, 1), int2(1, 0)).r * 255;'},
    ArraySampleBroadcast: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, 0.125).r * 255;'},
    ArraySampleTruncation: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, float4(0.125, 0.125, 1, 2)).r * 255;'},
    ArraySampleClamp: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, float3(0.125, 0.125, 1), int2(0, 0), 0.0).r * 255;'},
    ArraySampleStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeArray.Sample(sampler_ProbeArray, float3(0.125, 0.125, 1), int2(0, 0), 0.0, status).r * 255 + (status == 0 ? 0 : 1);'},
    BadArraySampleUVWidth: {probe: 'return ProbeArray.Sample(sampler_ProbeArray, float2(0.125, 0.125)).r * 255;'},
    ArrayLevelExact: {probe: 'return ProbeArray.SampleLevel(sampler_ProbeArray, float3(0.125, 0.125, 1), 1.0).r * 255;'},
    ArrayLevelOffset: {probe: 'return ProbeArray.SampleLevel(sampler_ProbeArray, float3(0.125, 0.125, 1), 0.0, int2(1, 0)).r * 255;'},
    ArrayLevelStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeArray.SampleLevel(sampler_ProbeArray, float3(0.125, 0.125, 1), 1.0, int2(0, 0), status).r * 255 + (status == 0 ? 0 : 1);'},
    BadArrayLevelUVWidth: {probe: 'return ProbeArray.SampleLevel(sampler_ProbeArray, float2(0.125, 0.125), 1.0).r * 255;'},
    ArrayGradExact: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0.5, 0), float2(0, 0.5)).r * 255;'},
    ArrayGradOffset: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0, 0), float2(0, 0), int2(1, 0)).r * 255;'},
    ArrayGradTruncation: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float3(0.5, 0, 1), float2(0, 0.5)).r * 255;'},
    ArrayGradBroadcast: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0.5, 0), 0.0).r * 255;'},
    ArrayGradClamp: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0.5, 0), float2(0, 0.5), int2(0, 0), 0.0).r * 255;'},
    ArrayGradStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0.5, 0), float2(0, 0.5), int2(0, 0), 0.0, status).r * 255 + (status == 0 ? 0 : 1);'},
    BadArrayGradWidth: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float1(0.5), float2(0, 0.5)).r * 255;'},
    BadArrayGradUVWidth: {probe: 'return ProbeArray.SampleGrad(sampler_ProbeArray, float2(0.125, 0.125), float2(0.5, 0), float2(0, 0.5)).r * 255;'},
    ArrayLoadExact: {probe: 'return ProbeArray.Load(int4(0, 0, 1, 1)).r * 255;'},
    ArrayLoadSliceZero: {probe: 'return ProbeArray.Load(int4(0, 0, 0, 1)).r * 255;'},
    ArrayLoadOffset: {probe: 'return ProbeArray.Load(int4(0, 0, 1, 0), int2(1, 0)).r * 255;'},
    ArrayLoadStatus: {setup: 'uint status = 0;',
        probe: 'return ProbeArray.Load(int4(0, 0, 1, 1), int2(0, 0), status).r * 255 + (status == 0 ? 0 : 1);'},
    BadArrayLoadWidth: {probe: 'return ProbeArray.Load(int3(0, 0, 1)).r * 255;'},
    ArrayTypedPair: {probe: 'return ProbeArrayPair.SampleLevel(sampler_ProbeArrayPair, float3(0.125, 0.125, 1), 1.0).y * 255;'},
    BadArrayTypedPairSwizzle: {probe: 'return ProbeArrayPair.SampleLevel(sampler_ProbeArrayPair, float3(0.125, 0.125, 1), 1.0).z * 255;'},
    ArrayBareFloat4: {probe: 'return ProbeBareArray.Load(int4(0, 0, 1, 1)).a * 255;'},
};

function shaderSource(name, {setup = '', probe}) {
    return `Shader "Hidden/UnityShaderAda/TextureSamplingMatrix/${name}" {
    Properties {
        ProbeTexture ("Probe Texture", 2D) = "black" {}
        ProbeArray ("Probe Array", 2DArray) = "" {}
        ProbeArrayPair ("Probe Array Pair", 2DArray) = "" {}
        ProbeBareArray ("Probe Bare Array", 2DArray) = "" {}
    }
    SubShader {
        Pass {
            Name "ObserveTextureSampling"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 4.5
            #include "TextureSamplingTypes.hlsl"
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

module.exports = {textureHeader, cases, shaderSource};
