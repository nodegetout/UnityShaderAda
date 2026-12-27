Shader "Hidden/UnityShaderAda/ComputedPassOwners"
{
    SubShader
    {
        Pass
        {
            Name "ConditionalObject"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local _ ROUTE_ON

            #define OWNER_CONDITIONAL 1
            #if defined(ROUTE_ON)
            #define SELECTED_HEADER "OwnedShared.hlsl"
            #else
            #define SELECTED_HEADER "OwnerFallback.hlsl"
            #endif
            #include SELECTED_HEADER

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadOwner(), 0, 0, 1); } // CONDITIONAL_CALL
            ENDHLSL
        }
        Pass
        {
            Name "Stringified"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define OWNER_STRINGIFIED 1
            #define STRINGIFY(path) #path
            #include STRINGIFY(OwnedShared.hlsl)
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadOwner(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "Literal"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define OWNER_LITERAL 1
            #include "OwnedShared.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadOwner(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "Unrelated"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #define UNRELATED_HEADER "OwnerFallback.hlsl"
            #include UNRELATED_HEADER
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(ReadOwner(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
