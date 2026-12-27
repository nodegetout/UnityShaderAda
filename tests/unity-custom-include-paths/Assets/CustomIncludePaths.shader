Shader "Hidden/UnityShaderAda/CustomIncludePaths"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "CustomInclude"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"

            #if defined(SHADER_API_METAL)
            #include "Assets/FallbackPrimary/Shared/Feature.hlsl"
            #else
            #include "Shared/Feature.hlsl"
            #endif

            float4 Frag(v2f_img input) : SV_Target
            {
                return IncludeTint();
            }
            ENDCG
        }
    }
}
