Shader "Hidden/UnityShaderAda/VariantCombinationsSmoke"
{
    SubShader
    {
        Pass
        {
            Name "Combinations"
            Cull Off
            ZWrite Off
            ZTest Always

            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ ENABLED
            #include "UnityCG.cginc"
            #include_with_pragmas "SharedGroups.hlsl"

            float4 frag(v2f_img input) : SV_Target
            {
                float3 color = 0;
                #if defined(ENABLED)
                    color.r = 1;
                #endif
                #if defined(SECOND)
                    color.g = 1;
                #elif defined(THIRD)
                    color.b = 1;
                #endif
                return float4(color, 1);
            }
            ENDCG
        }
    }
}
