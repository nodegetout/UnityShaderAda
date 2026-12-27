Shader "Hidden/UnityShaderAda/FunctionMacros" {
    SubShader {
        Pass {
            Name "FunctionPredicate"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ MACRO_FEATURE
            #include "UnityCG.cginc"

            #if defined(MACRO_FEATURE)
            #define LEVEL 3
            #else
            #define LEVEL 2
            #endif
            #include "FunctionPredicates.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                return float4(PREDICATE_RESULT / 255.0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
