const cases = {
    Control: 'float2 v = float2(1, 2); return all(v == float2(1, 2));',
    VectorGrowInit: 'float2 v = float2(1, 2); float4 wider = v; return wider.x;',
    VectorGrowAssign: 'float2 v = float2(1, 2); float4 wider = 0; wider = v; return wider.x;',
    VectorTruncateInit: 'float4 v = float4(1, 2, 3, 4); float2 shorter = v; return all(shorter == float2(1, 2));',
    VectorTruncateAssign: 'float4 v = float4(1, 2, 3, 4); float2 shorter = 0; shorter = v; return all(shorter == float2(1, 2));',
    VectorScalarInit: 'float4 v = 1.0; return all(v == float4(1, 1, 1, 1));',
    VectorScalarAdd: 'float2 v = float2(0, 2); return all(v + 1.0 == float2(1, 3));',
    MatrixScalarInit: 'float2x2 m = 1.0; return all(m[0] == float2(1, 1)) && all(m[1] == float2(1, 1));',
    VectorMismatchedAdd: 'float2 a = float2(1, 2); float3 b = float3(3, 4, 5); float2 sum = a + b; return all(sum == float2(4, 6));',
    MatrixDifferentRowsAdd: 'float2x2 a = float2x2(1, 2, 3, 4); float3x2 b = float3x2(5, 6, 7, 8, 9, 10); float2x2 sum = a + b; return all(sum[0] == float2(6, 8)) && all(sum[1] == float2(10, 12));',
    MatrixDifferentColumnsAdd: 'float2x2 a = float2x2(1, 2, 3, 4); float2x3 b = float2x3(5, 6, 7, 8, 9, 10); float2x2 sum = a + b; return all(sum[0] == float2(6, 8)) && all(sum[1] == float2(11, 13));',
    MatrixCrossedShapeAdd: 'float2x3 a = float2x3(1, 2, 3, 4, 5, 6); float3x2 b = float3x2(7, 8, 9, 10, 11, 12); float2x2 sum = a + b; return all(sum[0] == float2(8, 10)) && all(sum[1] == float2(13, 15));',
    IfVector: 'float2 v = float2(1, 0); if (v) return 1; return 0;',
    WhileVector: 'float2 v = float2(1, 0); while (v) { return 1; } return 0;',
    ConditionalVector: 'float2 v = float2(1, 0); float2 pick = v ? float2(1, 2) : float2(3, 4); return all(pick == float2(1, 4));',
    IfMatrix: 'float2x2 v = float2x2(1, 0, 0, 1); if (v) return 1; return 0;',
    WhileMatrix: 'float2x2 v = float2x2(1, 0, 0, 1); while (v) { return 1; } return 0;',
    ConditionalMatrix: 'float2x2 v = float2x2(1, 0, 0, 1); float2x2 pick = v ? float2x2(1, 2, 3, 4) : float2x2(5, 6, 7, 8); return all(pick[0] == float2(1, 6)) && all(pick[1] == float2(7, 4));',
    ScalarConditions: 'float v = 1; bool b = true; if (v) while (b) { return v ? 1 : 0; } return 0;',
    VectorReductionConditions: 'float2 v = float2(1, 2); if (any(v > 1)) return all(v > 0) ? 1 : 0; return 0;',
};

function shaderSource(name, body) {
    return `Shader "Hidden/UnityShaderAda/ExpressionTypes/${name}" {
    SubShader {
        Pass {
            Name "ObserveExpressionTypes"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            float Probe() {
                ${body}
            }
            float4 frag(v2f_img input) : SV_Target { return float4(0, Probe(), 0, 1); }
            ENDHLSL
        }
    }
    Fallback Off
}
`;
}

module.exports = {cases, shaderSource};
