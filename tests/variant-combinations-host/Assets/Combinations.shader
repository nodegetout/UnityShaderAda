Shader "Hidden/UnityShaderAda/VariantCombinationsSmoke"
{
    SubShader
    {
        Pass
        {
            Name "Exact"
            HLSLPROGRAM
            #pragma multi_compile_local _ EXACT_ON
            #include_with_pragmas "ExactGroups.hlsl"
            // exact-count-caret
            ENDHLSL
        }
        Pass
        {
            Name "Repeated"
            HLSLPROGRAM
            #pragma multi_compile_local _ REPEATED
            #pragma multi_compile_local _ REPEATED OTHER
            // repeated-count-caret
            ENDHLSL
        }
        Pass
        {
            Name "Stripped"
            HLSLPROGRAM
            #pragma multi_compile_local STRIP_FIRST STRIP_SECOND
            #pragma skip_variants STRIP_FIRST STRIP_SECOND
            // stripped-count-caret
            ENDHLSL
        }
        Pass
        {
            Name "Incomplete"
            HLSLPROGRAM
            #pragma multi_compile_local _ KNOWN_FIRST KNOWN_SECOND
            #include_with_pragmas "MissingGroups.hlsl"
            // incomplete-count-caret
            ENDHLSL
        }
    }
}
