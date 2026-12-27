Shader "Hidden/UnityShaderAda/BranchSyntax"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "BranchSyntax"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            // NATIVE_BRANCH_SYNTAX_DEFINE
            #include "UnityCG.cginc"

            float4 Frag(v2f_img input) : SV_Target
            {
                #if defined(ADA_BAD_SYNTAX)
                float value = (1.0 + 2.0; // BAD_BRANCH_DELIMITER
                return float4(value, 0, 0, 1);
                #else
                return float4(0, 1, 0, 1);
                #endif
            }
            ENDCG
        }
    }
}
