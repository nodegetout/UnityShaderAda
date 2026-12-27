Shader "Hidden/UnityShaderAda/IntrinsicArity"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "IntrinsicArity"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #define ADA_ARITY_PROFILE 0
            #include "IntrinsicArityShared.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float value = IntrinsicValue();
                return abs(value - 1.0) < 0.001 ? float4(0, 1, 0, 1) : float4(1, 0, 0, 1);
            }
            ENDCG
        }
    }
}
