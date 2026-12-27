Shader "Hidden/UnityShaderAda/UncertainTarget"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #if defined(SHADER_API_VULKAN)
            #pragma target 5.0
            #endif

            #if SHADER_TARGET >= 50
            float MaybeTarget() { return 50.0; }
            #else
            float MaybeTarget() { return 30.0; }
            #endif
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(MaybeTarget(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
