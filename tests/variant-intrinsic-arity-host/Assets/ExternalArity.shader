Shader "Hidden/UnityShaderAda/ExternalVariantArity"
{
    SubShader
    {
        Pass
        {
            Name "Short"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "ExternalArity.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadHeader(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "Full"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define ARITY_FULL 1
            #include "ExternalArity.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadHeader(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
