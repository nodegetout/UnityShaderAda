const aliasHeader = `namespace Types {
    typedef vector<float, 2> VecTemplate;
    typedef VecTemplate VecAlias;
    typedef matrix<float, 2, 3> MatAlias;
    struct Payload { float x; };
    typedef Payload PayloadAlias;
}
namespace Links {
    typedef Types::VecAlias CrossAlias;
    typedef Types::MatAlias CrossMatrix;
    typedef Types::PayloadAlias CrossStruct;
}`;

const aliasOverloads = [
    'float Pick(float2 value) { return 17; }',
    'float Pick(float value) { return 29; }',
];
const outVsIn = [
    'float Pick(out float value) { value = 17.75; return 17; }',
    'float Pick(in uint value) { return 29; }',
];
const outNumeric = [
    'float Pick(out float value) { value = 17.75; return 17; }',
    'float Pick(out uint value) { value = 29; return 29; }',
];
const crossDirection = [
    'float Pick(out uint value) { value = 17; return 17; }',
    'float Pick(in float value) { return 29; }',
];
const inoutNumeric = [
    'float Pick(inout float value) { value += 17.75; return 17; }',
    'float Pick(inout uint value) { value += 29; return 29; }',
];
const nominal = [
    'namespace Built { struct Payload { float x; }; }',
    'namespace Alt { struct Payload { float x; }; }',
];
const nominalOverloads = [
    ...nominal,
    'float Pick(Built::Payload value) { return value.x + 16; }',
    'float Pick(Alt::Payload value) { return value.x + 28; }',
];
const arrayAlias = 'typedef float2 Pair[2];';
const cases = {
    AliasLocal: [aliasOverloads, 'Links::CrossAlias value = float2(1, 2); return Pick(value);'],
    AliasFormal: [[...aliasOverloads, 'float Helper(Links::CrossAlias value) { return Pick(value); }'], 'return Helper(float2(1, 2));'],
    AliasConstructor: [aliasOverloads, 'return Pick(Links::CrossAlias(1, 2));'],
    AliasCast: [aliasOverloads, 'return Pick((Links::CrossAlias)1.0);'],
    AliasMatExact: [[
        'float Pick(float2x3 value) { return value[1].z + 11; }',
        'float Pick(float2x2 value) { return 29; }',
    ], 'Links::CrossMatrix value = float2x3(1, 2, 3, 4, 5, 6); return Pick(value);'],
    AliasStructExact: [[
        'float Pick(Types::Payload value) { return value.x + 16; }',
        'float Pick(float value) { return 29; }',
    ], 'Links::CrossStruct value; value.x = 1; return Pick(value);'],
    AliasDuplicateVector: [[
        'float Pick(Links::CrossAlias value) { return 17; }',
        'float Pick(float2 value) { return 29; }',
    ], 'return Pick(float2(1, 2));'],
    AliasDuplicateMatrix: [[
        'float Pick(Links::CrossMatrix value) { return 17; }',
        'float Pick(float2x3 value) { return 29; }',
    ], 'return Pick((float2x3)1.0);'],
    AliasDuplicateStruct: [[
        'float Pick(Links::CrossStruct value) { return 17; }',
        'float Pick(Types::Payload value) { return 29; }',
    ], 'Links::CrossStruct value; value.x = 1; return Pick(value);'],
    AliasShadow: [[...aliasOverloads, 'typedef float2 Choice;'],
        'typedef float Choice; Choice value = 1.0; return Pick(value);'],
    OutFloatToUint: [['void Pick(out float value) { value = 17.75; }'],
        'uint value = 0; Pick(value); return (float)value;'],
    OutUintToFloat: [['void Pick(out uint value) { value = 29; }'],
        'float value = 0; Pick(value); return value;'],
    OutIntToUint: [['void Pick(out int value) { value = 17; }'],
        'uint value = 0; Pick(value); return (float)value;'],
    InoutFloatToUint: [['void Pick(inout float value) { value += 17.75; }'],
        'uint value = 2; Pick(value); return (float)value;'],
    InoutUintToFloat: [['void Pick(inout uint value) { value += 29; }'],
        'float value = 2.75; Pick(value); return value;'],
    OutVectorNumeric: [['void Pick(out float2 value) { value = float2(17.5, 29.5); }'],
        'uint2 value = uint2(0, 0); Pick(value); return (float)value.y;'],
    InoutVectorNumeric: [['void Pick(inout uint2 value) { value += uint2(17, 29); }'],
        'float2 value = float2(1.5, 2.75); Pick(value); return value.y;'],
    ExactInVsConvertedOut: [outVsIn, 'uint value = 3; return Pick(value);'],
    ConvertedOutVsConvertedIn: [outVsIn, 'int value = 3; return Pick(value);'],
    ConvertedOutVsConvertedInReversed: [crossDirection, 'int value = 3; return Pick(value);'],
    TwoConvertedOut: [outNumeric, 'int value = 3; return Pick(value);'],
    TwoConvertedOutReordered: [outNumeric.slice().reverse(), 'int value = 3; return Pick(value);'],
    TwoConvertedInout: [inoutNumeric, 'int value = 3; return Pick(value);'],
    TwoConvertedInoutReordered: [inoutNumeric.slice().reverse(), 'int value = 3; return Pick(value);'],
    CrossedDirections: [[
        'float Pick(in float a, out uint b) { b = 7; return 17; }',
        'float Pick(out uint a, in float b) { a = 11; return 29; }',
    ], 'float a = 1.0; float b = 2.0; return Pick(a, b);'],
    OutputOnlyConst: [['void Pick(out float value) { value = 17.75; }'],
        'const uint value = 0; Pick(value); return (float)value;'],
    OutputOnlyTemporary: [['void Pick(out float value) { value = 17.75; }'],
        'Pick(1u); return 0;'],
    InoutOutputShape: [['void Pick(inout float2 value) { value += float2(17, 29); }'],
        'uint4 value = uint4(0, 0, 0, 0); Pick(value); return (float)value.y;'],
    NominalExactBuilt: [nominalOverloads, 'Built::Payload value; value.x = 1; return Pick(value);'],
    NominalExactAlt: [nominalOverloads, 'Alt::Payload value; value.x = 1; return Pick(value);'],
    NominalImplicitArgument: [[...nominal, 'float Pick(Alt::Payload value) { return value.x + 28; }'],
        'Built::Payload value; value.x = 1; return Pick(value);'],
    NominalImplicitAssign: [nominal, 'Built::Payload value; value.x = 1; Alt::Payload other = value; return other.x + 28;'],
    ArrayAliasToPlainParameter: [[arrayAlias, 'float Pick(float2 values[2]) { return values[1].y; }'],
        'Pair value; value[0] = 0; value[1] = float2(17, 29); return Pick(value);'],
    PlainArrayToAliasParameter: [[arrayAlias, 'float Pick(Pair values) { return values[1].y; }'],
        'float2 value[2]; value[0] = 0; value[1] = float2(17, 29); return Pick(value);'],
    ArrayAliasDuplicate: [[arrayAlias, 'float Pick(Pair values) { return 17; }', 'float Pick(float2 values[2]) { return 29; }'],
        'Pair value; value[0] = 0; value[1] = 0; return Pick(value);'],
    ArrayExtentCompetition: [[arrayAlias, 'float Pick(Pair values) { return 17; }', 'float Pick(float2 values[3]) { return 29; }'],
        'float2 value[2]; value[0] = 0; value[1] = 0; return Pick(value);'],
};

function shaderSource(name, [declarations, body]) {
    return `Shader "Hidden/UnityShaderAda/QualifiedOverloadMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveAliasWriteback"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            #include "Aliases.hlsl"
            ${declarations.join('\n            ')}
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

module.exports = {aliasHeader, cases, shaderSource};
