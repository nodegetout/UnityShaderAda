Shader "Hidden/UnityShaderAda/PlatformReturns"
{
    SubShader
    {
        Pass
        {
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile _ ADA_FORCE_PORTABLE
            #include "UnityCG.cginc"
            #include "PlatformReturns.hlsl"
            float4 frag(v2f_img input) : SV_Target { return float4(ProbePlatformReturn() / 255.0, 0, 0, 1); }
            ENDHLSL
        }
    }
}
