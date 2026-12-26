Shader "Hidden/UnityShaderAda/HlslReturnMembers"
{
    SubShader
    {
        Pass
        {
            Name "ReturnA"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "ReturnPayload.hlsl"

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target
            {
                float4 directColor = BuildPayload(1.0).returnedColor;
                float4 nestedColor = BuildPayload(2.0).inner.nestedTint;
                return float4((directColor + nestedColor).rgb, 1);
            }
            ENDHLSL
        }
        Pass
        {
            Name "ReturnB"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "ReturnPayload.hlsl"

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target
            {
                float4 alternateColor = BuildPayload(float2(1, 2)).alternateColor;
                float4 noArgsColor = MakePayload().returnedColor;
                return float4((alternateColor + noArgsColor).rgb, 1);
            }
            ENDHLSL
        }
    }
}
