Shader "Hidden/UnityShaderAda/RendererPreview"
{
    SubShader
    {
        Pass
        {
            Name "MetalOnly"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 4.5
            #pragma only_renderers metal
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float ModelA() { return float(SHADER_TARGET); } // METAL_MODEL
            float4 Frag() : SV_Target { return float4(ModelA(), 0, 0, 1); }
            ENDHLSL
        }
        Pass
        {
            Name "NoMetal"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma target 3.5
            #pragma exclude_renderers metal
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float ModelB() { return float(SHADER_TARGET); } // NO_METAL_MODEL
            float4 Frag() : SV_Target { return float4(ModelB(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
