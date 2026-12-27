Shader "Hidden/UnityShaderAda/UnknownFunctionMacro"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "MacroMath.hlsl"
            #define TEST ALIAS

            #if TEST(SHADER_API_METAL, 1)
            float MaybeMetal() { return 1.0; } // METAL_ON
            #else
            float MaybeMetal() { return 0.0; } // METAL_OFF
            #endif

            #if TEST(1)
            float WrongArity() { return 1.0; } // WRONG_ON
            #else
            float WrongArity() { return 0.0; } // WRONG_OFF
            #endif

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(MaybeMetal(), WrongArity(), 0, 1); }
            ENDHLSL
        }
    }
}
