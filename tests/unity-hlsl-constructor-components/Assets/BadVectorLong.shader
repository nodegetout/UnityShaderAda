Shader "Hidden/UnityShaderAda/HlslConstructorComponentsBadVectorLong"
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
                float3 value = float3(float2(0, 1), float2(2, 3)); // CONSTRUCTOR_UNDER_TEST
                return float4(value, 1);
            }
            ENDCG
        }
    }
}
