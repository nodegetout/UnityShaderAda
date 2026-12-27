Shader "Hidden/UnityShaderAda/VariantBranchLens"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "LensA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ FEATURE_ON
            #include "UnityCG.cginc"
            #include "BranchLensShared.hlsl"

            #if defined(FEATURE_ON)
            float3 PassTint() { return float3(1, 0, 0); } // LENS_A_ON
            #else
            float3 PassTint() { return float3(0, 0, 1); } // LENS_A_OFF
            #endif

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(PassTint() + SharedTint(), 1);
            }
            ENDCG
        }
        Pass
        {
            Name "LensB"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ FEATURE_ON
            #include "UnityCG.cginc"
            #include "BranchLensShared.hlsl"

            #if defined(FEATURE_ON)
            float3 PassTint() { return float3(0, 0, 1); } // LENS_B_ON
            #else
            float3 PassTint() { return float3(1, 0, 1); } // LENS_B_OFF
            #endif

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(PassTint() + SharedTint(), 1);
            }
            ENDCG
        }
    }
}
