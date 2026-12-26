Shader "Hidden/UnityShaderAda/VariantPlatformSmoke"
{
    SubShader
    {
        Pass
        {
            Name "PlatformStage"
            Cull Off
            ZWrite Off
            ZTest Always
            Blend Off

            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"

            float4 frag(v2f_img input) : SV_Target
            {
                float4 bits = 0;
                #if defined(SHADER_API_DESKTOP)
                    bits.r = 1;
                #endif
                #if defined(SHADER_API_MOBILE)
                    bits.g = 1;
                #endif
                #if defined(SHADER_STAGE_FRAGMENT)
                    bits.b = 1;
                #endif
                #if defined(SHADER_API_METAL)
                    bits.a = 1;
                #endif
                return bits;
            }
            ENDCG
        }
    }
}
