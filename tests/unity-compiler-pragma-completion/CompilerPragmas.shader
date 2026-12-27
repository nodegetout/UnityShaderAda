Shader "Hidden/UnityShaderAda/CompilerPragmas"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "OnlyRenderers"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ PRAGMA_HIGH
            #pragma target 3.0
            #pragma target 4.5 PRAGMA_HIGH
            #pragma require integers : PRAGMA_HIGH
            #pragma only_renderers metal vulkan
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                if (input.uv.x > 0.5)
                    return float4(SHADER_TARGET / 255.0, 0, 0, 1);

                #if defined(PRAGMA_HIGH)
                uint column = (uint)(input.uv.x * 8.0);
                return float4(0, (column & 1u) != 0u ? 1.0 : 0.0, 0, 1);
                #else
                return float4(0, 0, 1, 1);
                #endif
            }
            ENDCG
        }
        Pass
        {
            Name "ExcludeGles"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma target 3.0
            #pragma exclude_renderers gles3
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(1, 0, 0, 1);
            }
            ENDCG
        }
    }
}
