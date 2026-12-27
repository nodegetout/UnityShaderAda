Shader "Hidden/UnityShaderAda/UnknownComputedInclude"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #if defined(SHADER_API_METAL)
            #define UNCERTAIN_HEADER "ObjectOn.hlsl"
            #else
            #define UNCERTAIN_HEADER "ObjectOff.hlsl"
            #endif
            #include UNCERTAIN_HEADER

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ObjectValue(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
