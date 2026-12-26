Shader "Hidden/UnityShaderAda/HlslOutputArguments"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "OutputA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "OutputArguments.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectOutputArguments(), 0, 1);
            }
            ENDCG
        }
    }
}
