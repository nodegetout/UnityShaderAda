Shader "Hidden/UnityShaderAda/HlslConstructorComponentsBadVectorShort"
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
                float4 value = float4(float2(0, 1), 0.0); // CONSTRUCTOR_UNDER_TEST
                return value;
            }
            ENDCG
        }
    }
}
