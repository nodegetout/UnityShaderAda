Shader "Hidden/UnityShaderAda/HlslOutputArgumentsBadExpression"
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
                float value = 0.25;
                Bump(value + 1.0); // OUTPUT_ARGUMENT_ERROR
                return float4(value, 0, 0, 1);
            }
            ENDCG
        }
    }
}
