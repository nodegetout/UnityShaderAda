Shader "Hidden/UnityShaderAda/ExplicitTargets"
{
    SubShader
    {
        Pass
        {
            Name "TargetA"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local _ WHEN_ON
            #pragma target 3.0
            #pragma target 4.5 WHEN_ON
            #include "SharedTarget.hlsl"

            #if SHADER_TARGET >= 45
            float EmbeddedA() { return 45.0; }
            #else
            float EmbeddedA() { return 30.0; }
            #endif
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(EmbeddedA(), QueryShared(), 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "TargetB"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local _ WHEN_ON
            #pragma target 3.5
            #include_with_pragmas "TargetPragmas.hlsl"
            #include "SharedTarget.hlsl"

            #if SHADER_TARGET == 45
            float EmbeddedB() { return 45.0; }
            #else
            float EmbeddedB() { return 35.0; }
            #endif
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(EmbeddedB(), QueryShared(), 0, 1); }
            ENDHLSL
        }
    }
}
