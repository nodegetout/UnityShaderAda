Shader "Hidden/UnityShaderAda/HlslExtractLocal"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "ExtractA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ExtractLocal.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectExtract(0.0f), 0, 1);
            }
            ENDCG
        }
    }
}
