Shader "Hidden/UnityShaderAda/ComputedIncludes"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local _ ROUTE_ON

            #define STRINGIFY(path) #path
            #define STRINGIFY_EXPAND(path) STRINGIFY(path)
            #define Alias Alternative
            #if defined(ROUTE_ON)
            #define OBJECT_HEADER "ObjectOn.hlsl"
            #else
            #define OBJECT_HEADER "ObjectOff.hlsl"
            #endif

            #include OBJECT_HEADER
            #include STRINGIFY(Alias.hlsl)
            #include STRINGIFY_EXPAND(Alias.hlsl)
            #include "Literal.hlsl"

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ObjectValue(), RawArgument(), ExpandedArgument(), LiteralValue()); }
            ENDHLSL
        }
    }
}
