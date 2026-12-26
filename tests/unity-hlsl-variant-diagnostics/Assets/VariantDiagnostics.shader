Shader "Hidden/UnityShaderAda/HlslVariantDiagnostics"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "First"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ DIAG_ALT
            #define DIAG_FIRST 1
            #include "UnityCG.cginc"
            #include "DiagnosticContext.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float2 values = InspectDiagnostics();
                return float4(values.x, values.y > 0.5 ? 1.0 : 0.0, 1, 1);
            }
            ENDCG
        }
        Pass
        {
            Name "Second"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #pragma multi_compile_local _ DIAG_ALT
            #include "UnityCG.cginc"
            #include "DiagnosticContext.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float2 values = InspectDiagnostics();
                return float4(values.x, values.y > 0.5 ? 1.0 : 0.0, 1, 1);
            }
            ENDCG
        }
    }
}
