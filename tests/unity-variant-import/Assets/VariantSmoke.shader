Shader "Hidden/UnityShaderAda/VariantSmoke"
{
    SubShader
    {
        Pass
        {
            Name "A"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ FEATURE_ON
            #include "UnityCG.cginc"
            #define PASS_A 1
            #include "Shared.hlsl"
            ENDCG
        }
        Pass
        {
            Name "B"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ FEATURE_ON
            #include "UnityCG.cginc"
            #define PASS_B 1
            #include "Shared.hlsl"
            ENDCG
        }
    }
}
