Shader "Hidden/UnityShaderAda/IncludedRenderer"
{
    SubShader
    {
        Pass
        {
            Name "HeaderRestriction"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include_with_pragmas "RendererPragmas.hlsl"
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }
            float4 Frag() : SV_Target { return float4(1, 0, 0, 1); } // HEADER_CURSOR
            ENDHLSL
        }
    }
}
