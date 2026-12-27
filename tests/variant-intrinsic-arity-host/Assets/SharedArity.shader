Shader "Hidden/UnityShaderAda/SharedVariantArity"
{
    HLSLINCLUDE
    float SharedValue()
    {
        return lerp(
            0.0,
            1.0
            #if defined(SHADER_API_MOBILE)
            , 0.5
            #endif
        );
    }
    ENDHLSL

    SubShader
    {
        Pass
        {
            Name "A"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Vert(float4 position : POSITION) : SV_Position { return position; } // SHARED_A
            float4 Frag() : SV_Target { return float4(SharedValue(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "B"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Vert(float4 position : POSITION) : SV_Position { return position; } // SHARED_B
            float4 Frag() : SV_Target { return float4(SharedValue(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
