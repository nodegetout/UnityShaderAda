Shader "Hidden/UnityShaderAda/HlslMethodFields"
{
    SubShader
    {
        Pass
        {
            Name "MethodA"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "MethodFields.hlsl"

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target
            {
                MethodPayload payload;
                payload.tone = 0.2;
                payload.weight = 0.4;
                return float4(payload.Read(0.5), payload.Shadow(0.75), payload.tone, 1);
            }
            ENDHLSL
        }
        Pass
        {
            Name "MethodB"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "MethodFields.hlsl"

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target
            {
                MethodPayload payload;
                payload.tone = 0.35;
                payload.weight = 0.25;
                return float4(payload.Block(0.25), payload.Read(0.6), payload.tone, 1);
            }
            ENDHLSL
        }
    }
}
