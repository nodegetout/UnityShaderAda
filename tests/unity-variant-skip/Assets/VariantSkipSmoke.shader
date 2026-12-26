Shader "Hidden/UnityShaderAda/VariantSkipSmoke"
{
    SubShader
    {
        Pass
        {
            Name "Filtered"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ KEEP CUT
            #pragma skip_variants CUT
            #include "UnityCG.cginc"
            #include "Shared.hlsl"
            ENDCG
        }
        Pass
        {
            Name "Retained"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ KEEP CUT
            #include "UnityCG.cginc"
            #include "Shared.hlsl"
            ENDCG
        }
    }
}
