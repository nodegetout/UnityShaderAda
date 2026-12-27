Shader "Hidden/UnityShaderAda/PragmaEntries"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "PragmaEntries"
            CGPROGRAM
            #define ADA_ENTRY_PROFILE 0
            #if ADA_ENTRY_PROFILE == 1
            #pragma vertex MissingVertex
            #else
            #pragma vertex Vert
            #endif
            #if ADA_ENTRY_PROFILE == 3
            #include "EntryPragmas.hlsl"
            #else
            #include_with_pragmas "EntryPragmas.hlsl"
            #endif
            #include "UnityCG.cginc"

            v2f_img Vert(appdata_img input)
            {
                return vert_img(input);
            }

            float4 ValidFrag(v2f_img input) : SV_Target
            {
                return float4(0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
