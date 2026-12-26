Shader "Hidden/UnityShaderAda/PragmaIncludeSmoke"
{
    SubShader
    {
        Pass
        {
            Name "A"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #define PASS_A 1
            #include_with_pragmas "Shared.hlsl"
            ENDCG
        }
        Pass
        {
            Name "B"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #define PASS_B 1
            #include "Shared.hlsl"
            ENDCG
        }
    }
}
