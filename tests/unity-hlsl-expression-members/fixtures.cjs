const expressionHeader = `#ifndef ADA_EXPRESSION_TYPES_INCLUDED
#define ADA_EXPRESSION_TYPES_INCLUDED
struct Sample { float2 lanes; };
#endif
`;

const vector = 'float2 v = float2(3, 4);';
const matrix = 'float2x2 m = float2x2(3, 4, 5, 6);';
const array = 'float2 values[2]; values[0] = float2(3, 4); values[1] = float2(5, 6);';

const cases = {
    ArithmeticMember: {setup: vector, probe: 'return (v + 1.0).x;'},
    VectorArithmeticMember: {setup: vector, probe: 'return (v + float3(1, 2, 3)).y;'},
    VectorMultiplyTruncation: {setup: vector, probe: 'return (v * float3(2, 3, 4)).y;'},
    MatrixArithmeticRowMember: {setup: matrix, probe: 'return (m + float2x2(1, 2, 3, 4))[0].y;'},
    MatrixBroadcastRowMember: {setup: matrix, probe: 'return (m + 1.0)[1].x;'},
    ScalarConditionalMember: {setup: vector, probe: 'return (true ? v : float2(8, 9)).y;'},
    ScalarConditionalBroadcastMember: {setup: vector, probe: 'return (false ? v : 7.0).y;'},
    VectorConditionalMember: {setup: vector, probe: 'return (bool2(true, false) ? v : float2(8, 9)).y;'},
    VectorConditionalScalarBranches: {probe: 'return (bool2(true, false) ? 3.0 : 7.0).y;'},
    VectorConditionalWideBranches: {probe: 'return (bool2(true, false) ? float3(3, 4, 5) : float3(7, 8, 9)).y;'},
    VectorConditionalWideBranchZ: {probe: 'return (bool2(true, false) ? float3(3, 4, 5) : float3(7, 8, 9)).z;'},
    MatrixConditionalRowMember: {setup: matrix, probe: 'return (bool2x2(true, false, false, true) ? m : float2x2(8, 9, 10, 11))[0].y;'},
    ArrayIndexMember: {setup: array, probe: 'return values[1].y;'},
    StructArrayIndexMember: {setup: 'Sample values[2]; values[1].lanes = float2(5, 6);', probe: 'return values[1].lanes.y;'},
    VectorIndexMember: {setup: vector, probe: 'return v[1].xxx.y;'},
    MatrixIndexMember: {setup: matrix, probe: 'return m[1].y;'},
    NegativeArithmeticSwizzle: {setup: vector, probe: 'return (v + 1.0).z;'},
    NegativeMatrixRowSwizzle: {setup: matrix, probe: 'return m[1].z;'},
    CrossedMatrixArithmetic: {setup: 'float2x3 a = (float2x3)1.0; float3x2 b = (float3x2)2.0;',
        probe: 'return (a + b)[0].x;'},
    InvalidVectorCondition: {setup: vector, probe: 'if (v) return 1; return 0;'},
    InvalidMatrixCondition: {setup: matrix, probe: 'if (m) return 1; return 0;'},
    MismatchedVectorTernary: {setup: vector, probe: 'return (bool3(true, false, true) ? v : float2(8, 9)).y;'},
    ScalarIndex: {setup: 'float value = 3;', probe: 'return value[0];'},
    ScalarOutOfBoundsIndex: {setup: 'float value = 3;', probe: 'return value[1];'},
    FloatArrayIndex: {setup: array, probe: 'return values[1.75].y;'},
    NegativeFractionalArrayIndex: {setup: array, probe: 'return values[-0.75].y;'},
    FloatVectorIndex: {setup: vector, probe: 'return v[1.75];'},
    FloatMatrixIndex: {setup: matrix, probe: 'return m[1.75].y;'},
    VectorArrayIndex: {setup: array, probe: 'return values[int2(0, 1)].y;'},
    VectorVectorIndex: {setup: vector, probe: 'return v[int2(0, 1)];'},
    VectorMatrixIndex: {setup: matrix, probe: 'return m[int2(0, 1)].y;'},
    OutOfBoundsArray: {setup: array, probe: 'return values[2].y;'},
    OutOfBoundsVector: {setup: vector, probe: 'return v[2];'},
    OutOfBoundsMatrix: {setup: matrix, probe: 'return m[2].y;'},
    NegativeArrayIndex: {setup: array, probe: 'return values[-1].y;'},
};

function shaderSource(name, {setup = '', probe}) {
    return `Shader "Hidden/UnityShaderAda/AliasMemberMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveExpressionMembers"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            #include "ExpressionTypes.hlsl"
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

module.exports = {expressionHeader, cases, shaderSource};
