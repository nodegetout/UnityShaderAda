Shader "Hidden/UnityShaderAda/HlslSwizzlesBadVectorBounds"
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
                float2 pair = float2(0.25, 0.5);
                float value = pair.w; // SWIZZLE_UNDER_TEST
                return float4(value, 0, 0, 1);
            }
            ENDCG
        }
    }
}
