Shader "Hidden/UnityShaderAda/DefinedTarget"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #define ALLOW_HIGH_TARGET 1
            #if defined(ALLOW_HIGH_TARGET)
            #pragma target 4.5
            #endif

            #if SHADER_TARGET >= 45
            float DefinedTarget() { return 45.0; }
            #else
            float DefinedTarget() { return 30.0; }
            #endif
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(DefinedTarget(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
