const returnHeader = `#ifndef ADA_OVERLOAD_RETURN_TYPES
#define ADA_OVERLOAD_RETURN_TYPES

struct ScalarPayload { float scalarTone; };
struct VectorPayload { float2 vectorTone; };
struct OutputPayload { float outputTone; };

namespace Scope {
    ScalarPayload Build(float scalarValue) {
        ScalarPayload result;
        result.scalarTone = scalarValue + 10;
        return result;
    }
    VectorPayload Build(float2 vectorValue) {
        VectorPayload result;
        result.vectorTone = vectorValue + float2(15, 20);
        return result;
    }

    VectorPayload Convert(float2 vectorValue) { return Build(vectorValue); }
    ScalarPayload Convert(float4 vectorValue) { return Build(vectorValue.x); }

    float2 Shape(float scalarValue) { return float2(scalarValue, 13); }
    float4 Shape(float2 vectorValue) { return float4(vectorValue, 27, 31); }

    ScalarPayload ReadOutput(in float scalarValue) { return Build(scalarValue); }
    OutputPayload ReadOutput(out float2 value) {
        value = float2(17, 29);
        OutputPayload result;
        result.outputTone = 31;
        return result;
    }
}

namespace Other {
    ScalarPayload Build(float2 vectorValue) { return Scope::Build(vectorValue.y + 30); }
}

#endif
`;

const crossed = `ScalarPayload Pair(float left, uint right) { return Scope::Build(left); }
VectorPayload Pair(uint left, float right) { return Scope::Build(float2(left, right)); }`;
const aliasEquivalent = `typedef float ScalarAlias;
ScalarPayload AliasCase(ScalarAlias value) { return Scope::Build(value); }
ScalarPayload AliasCase(float value) { return Scope::Build(value); }`;
const widened = `VectorPayload Widen(float3 value) { return Scope::Build(value.xy); }
ScalarPayload Widen(float4 value) { return Scope::Build(value.x); }`;
const matrixWidened = `VectorPayload WidenMatrix(float3x3 value) { return Scope::Build(value[0].xy); }`;

const cases = {
    ExactScalarMember: {probe: 'return Scope::Build(1.0f).scalarTone;'},
    ExactVectorMember: {probe: 'return Scope::Build(float2(1, 2)).vectorTone.y;'},
    QualifiedSiblingMember: {probe: 'return Other::Build(float2(1, 2)).scalarTone;'},
    ConvertedUniqueMember: {probe: 'return Scope::Convert(int2(1, 2)).vectorTone.y;'},
    ExactVectorWideSwizzle: {probe: 'return Scope::Shape(float2(1, 2)).z;'},
    ExactVectorNarrowSwizzle: {probe: 'return Scope::Shape(1.0f).y;'},
    OutputWritableMember: {
        setup: 'float2 value = float2(0, 0);',
        probe: 'return Scope::ReadOutput(value).outputTone + value.y;',
    },
    OutputWritableSwizzleMember: {
        setup: 'float4 value = 0;',
        probe: 'return Scope::ReadOutput(value.yz).outputTone + value.z;',
    },
    OutputLiteralFallsBack: {probe: 'return Scope::ReadOutput(float2(1, 2)).scalarTone;'},
    WrongFieldAfterExactCall: {probe: 'return Scope::Build(1.0f).vectorTone.y;'},
    OutOfRangeAfterExactCall: {probe: 'return Scope::Shape(1.0f).z;'},
    CrossedAmbiguity: {declarations: crossed, probe: 'return Pair(1.0f, 2.0f).scalarTone;'},
    AliasAmbiguity: {declarations: aliasEquivalent, probe: 'return AliasCase(1.0f).scalarTone;'},
    WrongArity: {probe: 'return Scope::Build().scalarTone;'},
    WidenVectorNoMatch: {declarations: widened, probe: 'return Widen(float2(1, 2)).vectorTone.y;'},
    WidenMatrixNoMatch: {declarations: matrixWidened, probe: 'return WidenMatrix((float2x2)1.0f).vectorTone.y;'},
};

function shaderSource(name, {declarations = '', setup = '', probe}) {
    return `Shader "Hidden/UnityShaderAda/AliasMemberMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveOverloadReturn"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            #include "ReturnTypes.hlsl"
            ${declarations}
            float Probe() {
                ${setup}
                ${probe} // PROBE
            }
            float4 frag(v2f_img input) : SV_Target {
                return float4(Probe() / 255.0, 1, 0, 1);
            }
            ENDHLSL
        }
    }
}
`;
}

module.exports = {returnHeader, cases, shaderSource};
