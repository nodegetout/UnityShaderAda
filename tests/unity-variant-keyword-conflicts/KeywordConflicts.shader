Shader "Hidden/UnityShaderAda/KeywordConflicts"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "FirstOrder"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ FIRST SECOND
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                #if defined(FIRST) && defined(SECOND)
                return float4(1, 1, 0, 1);
                #elif defined(FIRST)
                return float4(1, 0, 0, 1);
                #elif defined(SECOND)
                return float4(0, 1, 0, 1);
                #else
                return float4(0, 0, 1, 1);
                #endif
            }
            ENDCG
        }
        Pass
        {
            Name "SecondOrder"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ SECOND FIRST
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                #if defined(FIRST) && defined(SECOND)
                return float4(1, 1, 0, 1);
                #elif defined(FIRST)
                return float4(1, 0, 0, 1);
                #elif defined(SECOND)
                return float4(0, 1, 0, 1);
                #else
                return float4(0, 0, 1, 1);
                #endif
            }
            ENDCG
        }
    }
}
