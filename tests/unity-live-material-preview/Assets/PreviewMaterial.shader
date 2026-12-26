Shader "Hidden/UnityShaderAda/LiveMaterialPreview"
{
    Properties
    {
        _MainTex ("Preview Texture", 2D) = "white" {}
    }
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

            sampler2D _MainTex;

            float4 Frag(v2f_img input) : SV_Target
            {
                float4 color = tex2D(_MainTex, input.uv);
                #if defined(PREVIEW_RED)
                return color.grba;
                #else
                return color;
                #endif
            }
            ENDCG
        }
    }
}
