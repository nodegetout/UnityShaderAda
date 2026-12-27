Shader "Hidden/UnityShaderAda/VariantArityControls"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UserOverloads.hlsl"
            #define ARGS 0.0, 1.0, 0.5

            float4 Vert(float4 position : POSITION) : SV_Position { return position; } // CONTROL_CURSOR
            float4 Frag() : SV_Target
            {
                float user = clamp(0.25, 0.75);
                float fromMacro = lerp(ARGS);
                float clean = lerp(0.25, 0.75);
                return float4(user, fromMacro, clean, 1);
            }
            ENDHLSL
        }
    }
}
