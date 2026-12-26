Shader "Hidden/UnityShaderAda/HlslChangeSignature"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "SignatureA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "SignatureDefinition.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float reordered = CombineSignature(float(0.25f) /* amount */, float2(0.125f, 0.25f));
                float neighbor = CombineSignature(float2(0.125f, 0.0f), float2(0.0f, 0.375f));
                return float4(0, reordered + neighbor, 0, 1);
            }
            ENDCG
        }
    }
}
