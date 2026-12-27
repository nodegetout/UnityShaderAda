Shader "Hidden/UnityShaderAda/MacroPragmaIncludes"
{
    HLSLINCLUDE
    #define OBJECT_HEADER "KeywordTarget.hlsl"
    ENDHLSL

    SubShader
    {
        Pass
        {
            Name "Object"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #include_with_pragmas OBJECT_HEADER
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(HeaderFlag(), float(SHADER_TARGET), 0, 1); } // OBJECT_CALL
            ENDHLSL
        }
        Pass
        {
            Name "Stringified"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #define STRINGIFY_INNER(path) #path
            #define STRINGIFY_EXPAND(path) STRINGIFY_INNER(path)
            #define HeaderAlias KeywordTarget
            #include_with_pragmas STRINGIFY_EXPAND(HeaderAlias.hlsl)
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(HeaderFlag(), float(SHADER_TARGET), 0, 1); } // STRING_CALL
            ENDHLSL
        }
        Pass
        {
            Name "Plain"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.0
            #include OBJECT_HEADER
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(HeaderFlag(), float(SHADER_TARGET), 0, 1); } // PLAIN_CALL
            ENDHLSL
        }
    }
}
