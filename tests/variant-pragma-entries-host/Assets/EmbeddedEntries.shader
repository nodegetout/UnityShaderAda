Shader "Hidden/UnityShaderAda/EmbeddedVariantEntries"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #if defined(SHADER_API_MOBILE)
            #pragma vertex MissingMobileVertex
            #pragma fragment MissingMobileFragment
            #else
            #pragma vertex Vert
            #pragma fragment Frag
            #endif

            float4 Vert(float4 position : POSITION) : SV_Position { return position; } // EMBEDDED_CURSOR
            float4 Frag() : SV_Target { return float4(1, 0, 0, 1); }
            ENDHLSL
        }
    }
}
