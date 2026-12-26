Shader "Hidden/UnityShaderAda/HlslOutputArgumentsBadSwizzle"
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
                float4 lanes = float4(0, 0, 0, 0);
                SetPair(lanes.xx); // OUTPUT_ARGUMENT_ERROR
                return lanes;
            }
            ENDCG
        }
    }
}
