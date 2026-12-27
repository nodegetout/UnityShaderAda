Shader "Hidden/UnityShaderAda/EmbeddedVariantArity"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Vert(float4 position : POSITION) : SV_Position { return position; } // EMBEDDED_CURSOR

            float4 Frag() : SV_Target
            {
                float value = lerp(
                    0.0,
                    1.0
                    #if defined(SHADER_API_MOBILE)
                    , 0.5
                    #endif
                );
                return float4(value, 0, 0, 1);
            }
            ENDHLSL
        }
    }
}
