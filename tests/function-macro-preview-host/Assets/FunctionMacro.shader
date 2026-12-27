Shader "Hidden/UnityShaderAda/FunctionMacroPreview"
{
    SubShader
    {
        Pass
        {
            Name "KeywordPass"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local _ OPTION
            #include "MacroMath.hlsl"
            #define TEST ALIAS
            #define WRAP(value, threshold) TEST(ADD(value, ZERO()), threshold)

            #if WRAP(OPTION, ADD(ZERO(), 1))
            float KeywordValue() { return 1.0; } // KEYWORD_ON
            #else
            float KeywordValue() { return 0.0; } // KEYWORD_OFF
            #endif

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(KeywordValue(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "Low"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define PASS_VALUE 0
            #include "MacroShared.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadPassValue(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "High"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define PASS_VALUE 2
            #include "MacroShared.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadPassValue(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
