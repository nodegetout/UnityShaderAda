Shader "Hidden/UnityShaderAda/HlslSwizzlesProbeScalarReplicate"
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
                return scalarValue.xxxx; // SWIZZLE_UNDER_TEST
            }
            ENDCG
        }
    }
}
