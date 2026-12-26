Shader "Hidden/UnityShaderAda/LiveRenderSmoke"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "PREVIEW"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ PREVIEW_RED
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                #if defined(PREVIEW_RED)
                return float4(1, 0, 0, 1);
                #else
                return float4(0, 0, 1, 1);
                #endif
            }
            ENDCG
        }
    }
}
