Shader "Hidden/UnityShaderAda/SharedVariantEntries"
{
    HLSLINCLUDE
    #pragma vertex SharedVert
    ENDHLSL

    SubShader
    {
        Pass
        {
            Name "SharedA"
            HLSLPROGRAM
            #pragma fragment Frag
            #if !defined(SHADER_API_MOBILE)
            float4 SharedVert(float4 position : POSITION) : SV_Position { return position; }
            #endif
            float4 Frag() : SV_Target { return float4(1, 0, 0, 1); } // SHARED_A
            ENDHLSL
        }
        Pass
        {
            Name "SharedB"
            HLSLPROGRAM
            #pragma fragment Frag
            #if !defined(SHADER_API_MOBILE)
            float4 SharedVert(float4 position : POSITION) : SV_Position { return position; }
            #endif
            float4 Frag() : SV_Target { return float4(0, 1, 0, 1); } // SHARED_B
            ENDHLSL
        }
    }
}
