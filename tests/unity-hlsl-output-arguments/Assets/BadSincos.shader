Shader "Hidden/UnityShaderAda/HlslOutputArgumentsBadSincos"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "Reject"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "OutputArguments.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float cosine = 0.0;
                sincos(0.0, 0.25, cosine); // OUTPUT_ARGUMENT_ERROR
                return float4(cosine, 0, 0, 1);
            }
            ENDCG
        }
    }
}
