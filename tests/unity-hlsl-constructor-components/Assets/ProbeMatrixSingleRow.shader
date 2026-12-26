Shader "Hidden/UnityShaderAda/HlslConstructorComponentsProbeMatrixSingleRow"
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
                float2x2 value = float2x2(float2(0.25, 0.5)); // CONSTRUCTOR_UNDER_TEST
                return float4(value[0], value[1]);
            }
            ENDCG
        }
    }
}
