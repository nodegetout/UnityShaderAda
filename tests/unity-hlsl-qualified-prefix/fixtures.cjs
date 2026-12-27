const typedModes = [
    'float Choose(in float value) { return value + 10; }',
    'float Choose(out float2 value) { value = float2(17, 29); return 53; }',
    'float Choose(inout uint value) { value += 40; return 61; }',
];
const vectorOutput = [
    'float Choose(out float2 value) { value = float2(17, 29); return 53; }',
];
const vectorInout = [
    'float Choose(inout float2 value) { value += float2(11, 13); return 53; }',
];

const cases = {
    ExactInput: [typedModes, 'float v = 1; return Scope::Choose(v);'],
    ExactOutput: [typedModes, 'float2 v = float2(0, 0); Scope::Choose(v); return v.y;'],
    ExactInout: [typedModes, 'uint v = 3; Scope::Choose(v); return (float)v;'],
    LiteralInput: [typedModes, 'return Scope::Choose(1.0f);'],
    LiteralOutputCandidate: [typedModes, 'return Scope::Choose(float2(1, 2));'],
    LiteralInoutCandidate: [typedModes, 'return Scope::Choose(1u);'],
    LiteralOnlyOutput: [vectorOutput, 'return Scope::Choose(float2(1, 2));'],
    WritableSwizzle: [typedModes, 'float4 v = 0; Scope::Choose(v.yz); return v.z;'],
    RepeatedSwizzle: [typedModes, 'float2 v = 0; return Scope::Choose(v.xx);'],
    OutOnlyRepeatedSwizzle: [vectorOutput, 'float2 v = 0; return Scope::Choose(v.xx);'],
    OutScalarCopyBack: [['void Choose(out float value) { value = 17; }'],
        'float2 v = float2(1, 2); Scope::Choose(v); return v.x + v.y;'],
    InoutScalarCopyBack: [['void Choose(inout float value) { value += 17; }'],
        'float2 v = float2(1, 2); Scope::Choose(v); return v.x + v.y;'],
    OutTruncate: [vectorOutput, 'float4 v = float4(1, 2, 3, 4); Scope::Choose(v); return v.y;'],
    OutWiden: [vectorOutput, 'float v = 1; Scope::Choose(v); return v;'],
    InoutTruncate: [vectorInout, 'float4 v = float4(1, 2, 3, 4); Scope::Choose(v); return v.y;'],
    InoutBroadcast: [vectorInout, 'float v = 1; Scope::Choose(v); return v;'],
    SameTypeInOut: [[
        'float Choose(in float value) { return value + 11; }',
        'float Choose(out float value) { value = 29; return 53; }',
    ], 'float v = 1; return Scope::Choose(v);'],
    SameTypeInoutOut: [[
        'float Choose(inout float value) { value += 11; return 17; }',
        'float Choose(out float value) { value = 29; return 53; }',
    ], 'float v = 1; return Scope::Choose(v);'],
};

function shaderSource(name, [declarations, body]) {
    return `Shader "Hidden/UnityShaderAda/QualifiedOverloadMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveQualifiedPrefix"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            namespace Scope {
                ${declarations.join('\n                ')}
            }
            float Probe() { ${body} }
            float4 frag(v2f_img input) : SV_Target {
                return float4(Probe() / 255.0, 1, 0, 1);
            }
            ENDHLSL
        }
    }
}
`;
}

module.exports = {cases, shaderSource};
