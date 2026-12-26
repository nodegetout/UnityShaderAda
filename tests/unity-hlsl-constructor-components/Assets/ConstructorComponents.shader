Shader "Hidden/UnityShaderAda/HlslConstructorComponents"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "ConstructorA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ConstructorComponents.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectConstructorComponents(), 0, 1);
            }
            ENDCG
        }
    }
}
