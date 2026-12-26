Shader "Hidden/UnityShaderAda/HlslOutputArgumentsBadLiteral"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "Reject"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "OutputArguments.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                SetTone(0.25); // OUTPUT_ARGUMENT_ERROR
                return float4(0, 0, 0, 1);
            }
            ENDCG
        }
    }
}
