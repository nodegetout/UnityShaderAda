Shader "Hidden/UnityShaderAda/HlslInlineLocal"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "InlineA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "InlineLocal.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectInline(0.0), 0, 1);
            }
            ENDCG
        }
    }
}
