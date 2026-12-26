Shader "Hidden/UnityShaderAda/HlslSwizzlesProbeScalarY"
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
                float scalarValue = 0.25;
                float value = scalarValue.y; // SWIZZLE_UNDER_TEST
                return float4(value, 0, 0, 1);
            }
            ENDCG
        }
    }
}
