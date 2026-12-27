Shader "Hidden/UnityShaderAda/GeneratedDocs"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "GeneratedDocs.hlsl"

            float4 Vert(float4 position : POSITION) : SV_POSITION { return position; }
            float4 Frag() : SV_Target
            {
                return float4(XmlTone(0.5), DoxygenTone(0.5), 0, 1);
            }
            ENDHLSL
        }
    }
}
