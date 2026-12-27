Shader "Hidden/UnityShaderAda/HlslAddParameter"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "AddA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ParameterDefinition.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float energy = ScaleEnergy(float(0.375f))
                    + ScaleEnergy(float2(0.125f, 0.0f), float2(0.0f, 0.125f), float(1.0f))
                    + BiasEnergy(float(0.125f), float(0.25f));
                return float4(0, energy, 0, 1);
            }
            ENDCG
        }
    }
}
