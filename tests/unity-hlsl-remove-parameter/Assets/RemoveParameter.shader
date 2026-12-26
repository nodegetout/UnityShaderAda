Shader "Hidden/UnityShaderAda/HlslRemoveParameter"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "RemoveA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ParameterDefinition.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float adjusted = AdjustEnergy(float(0.75f), float(0.25f) /* spare */);
                float neighbor = AdjustEnergy(float2(0.125f, 0.0f), float2(0.0f, 0.125f));
                return float4(0, adjusted + neighbor, 0, 1);
            }
            ENDCG
        }
    }
}
