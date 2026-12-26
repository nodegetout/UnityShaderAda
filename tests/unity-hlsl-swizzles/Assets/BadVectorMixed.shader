Shader "Hidden/UnityShaderAda/HlslSwizzlesBadVectorMixed"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "Probe"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                float4 lanes = float4(0.25, 0.5, 0.75, 1.0);
                float2 value = lanes.xg; // SWIZZLE_UNDER_TEST
                return float4(value, 0, 1);
            }
            ENDCG
        }
    }
}
