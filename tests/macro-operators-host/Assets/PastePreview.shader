Shader "Hidden/UnityShaderAda/PastePreview"
{
    SubShader
    {
        Pass
        {
            Name "Keyword"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local _ OPTION
            #include "PasteMacros.hlsl"
            #if defined(OPTION)
            #define OPTION_VALUE 1 // OPTION_INIT_ON
            #else
            #define OPTION_VALUE 0 // OPTION_INIT_OFF
            #endif
            #define RAW_SUFFIX 1

            #if JOIN(1, OPTION_VALUE) == 11
            float KeywordNumber() { return 11.0; } // KEYWORD_ON
            #else
            float KeywordNumber() { return 10.0; } // KEYWORD_OFF
            #endif

            #if RAW_JOIN(SLOT_, RAW_SUFFIX) == 1 && JOIN(SLOT_, RAW_SUFFIX) == 1
            float RawDifference() { return 1.0; } // RAW_OK
            #else
            float RawDifference() { return 0.0; } // RAW_WRONG
            #endif

            #if RAW_JOIN(1, !) == 1
            float InvalidPaste() { return 1.0; } // MALFORMED_IF
            #else
            float InvalidPaste() { return 0.0; } // MALFORMED_ELSE
            #endif

            #if JOIN(1, SHADER_API_METAL) == 11
            float ApiNumber() { return 11.0; } // API_ON
            #else
            float ApiNumber() { return 10.0; } // API_OFF
            #endif

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(KeywordNumber(), RawDifference(), InvalidPaste(), ApiNumber()); }
            ENDHLSL
        }
        Pass
        {
            Name "Low"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define PASS_SUFFIX 0
            #include "PasteShared.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadPassNumber(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "High"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define PASS_SUFFIX 1
            #include "PasteShared.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadPassNumber(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
