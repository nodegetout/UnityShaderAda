Shader "Hidden/UnityShaderAda/HlslSwizzlesProbeChainWriteSingle"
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
                float2 lanes = float2(0.25, 0.5);
                lanes.xx.x = 0; // SWIZZLE_UNDER_TEST
                return float4(lanes, 0, 1);
            }
            ENDCG
        }
    }
}
