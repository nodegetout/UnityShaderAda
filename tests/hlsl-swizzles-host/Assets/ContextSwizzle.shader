Shader "Hidden/UnityShaderAda/ContextSwizzle"
{
    SubShader
    {
        Pass
        {
            Name "Narrow"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_local _ WIDE_FEATURE
            #include "ContextSwizzle.hlsl"
            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target { return float4(ReadContextSwizzle(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "Wide"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_local _ WIDE_FEATURE
            #define WIDE_PASS 1
            #include "ContextSwizzle.hlsl"
            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target { return float4(ReadContextSwizzle(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
