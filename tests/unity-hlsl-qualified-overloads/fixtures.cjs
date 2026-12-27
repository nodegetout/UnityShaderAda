const numericVsBroadcast = [
    'float Choose(float candidate) { return 17; }',
    'float Choose(int2 candidate) { return 29; }',
];
const reverseNumericVsBroadcast = [
    'float Choose(uint candidate) { return 17; }',
    'float Choose(float2 candidate) { return 29; }',
];
const crossed = [
    'float Choose(float left, uint right) { return 17; }',
    'float Choose(uint left, float right) { return 29; }',
];
const scalarConversions = [
    'float Choose(float value) { return 17; }',
    'float Choose(uint value) { return 29; }',
];
const truncationVsNumeric = [
    'float Choose(float2 value) { return 17; }',
    'float Choose(uint4 value) { return 29; }',
];

const cases = {
    Control: [[], 'return 11;'],
    ExactFloat: [[...scalarConversions, 'float Choose(float2 value) { return 41; }'], 'return Scope::Choose(1.0f);'],
    ExactUint: [[...scalarConversions, 'float Choose(float2 value) { return 41; }'], 'return Scope::Choose(1u);'],
    ExactFloat2: [[...scalarConversions, 'float Choose(float2 value) { return 41; }'], 'return Scope::Choose(float2(1, 2));'],
    SingleNumeric: [['float Choose(float value) { return value * 17; }'], 'return Scope::Choose(1u);'],
    SingleBroadcast: [['float Choose(int2 value) { return value.y * 29; }'], 'return Scope::Choose(1);'],
    NumericVsBroadcast: [numericVsBroadcast, 'return Scope::Choose(1);'],
    NumericVsBroadcastReordered: [numericVsBroadcast.slice().reverse(), 'return Scope::Choose(1);'],
    FloatNumericVsBroadcast: [reverseNumericVsBroadcast, 'return Scope::Choose(1.0f);'],
    SignedScalarConversions: [scalarConversions, 'return Scope::Choose(1);'],
    SingleTruncate: [['float Choose(float2 value) { return value.x + value.y * 13; }'], 'return Scope::Choose(float4(3, 2, 7, 9));'],
    TruncateVsNumeric: [truncationVsNumeric, 'return Scope::Choose(float4(1, 2, 3, 4));'],
    SingleWiden: [['float Choose(float4 value) { return value.x; }'], 'return Scope::Choose(float2(1, 2));'],
    CrossedPreference: [crossed, 'return Scope::Choose(1.0f, 2.0f);'],
    CrossedPreferenceReordered: [crossed.slice().reverse(), 'return Scope::Choose(1.0f, 2.0f);'],
    DefaultTail: [['float Choose(float value, float bias = 0.25f) { return (value + bias) * 100; }'], 'return Scope::Choose(1.0f);'],
    OutputAndInout: [[
        'void Choose(out float value) { value = 5; }',
        'void Adjust(inout float value) { value *= 3; }',
    ], 'float value; Scope::Choose(value); Scope::Adjust(value); return value;'],
};

function shaderSource(name, [declarations, body]) {
    return `Shader "Hidden/UnityShaderAda/QualifiedOverloadMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveQualifiedOverloads"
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
