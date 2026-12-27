Shader "Hidden/UnityShaderAda/HlslChangeReturnType"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "ReturnTypeA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ReturnDefinition.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float energy = Consume(ReturnEnergy(int(1))) + Consume(ReturnEnergy(int(-2)))
                    + Consume(ReturnEnergy(float2(1.0f, 1.0f)));
                return abs(energy - 1.0f) < 0.001f ? float4(0, 1, 0, 1) : float4(1, 0, 0, 1);
            }
            ENDCG
        }
    }
}
