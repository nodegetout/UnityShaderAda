Shader "Hidden/UnityShaderAda/ExternalVariantEntries"
{
    SubShader
    {
        Pass
        {
            Name "PragmaInclude"
            HLSLPROGRAM
            #include "RegularDeclarations.hlsl"
            #include_with_pragmas "HeaderEntries.hlsl"
            #pragma fragment Frag
            float4 Frag(HeaderVaryings input) : SV_Target { return Shade(input.payload); } // SPECIAL_CURSOR
            ENDHLSL
        }
        Pass
        {
            Name "OrdinaryInclude"
            HLSLPROGRAM
            #include "RegularDeclarations.hlsl"
            #include "HeaderEntries.hlsl"
            #pragma vertex HeaderVert
            #pragma fragment Frag
            float4 Frag(HeaderVaryings ordinary) : SV_Target { return Shade(ordinary.payload); } // ORDINARY_CURSOR
            ENDHLSL
        }
    }
}
