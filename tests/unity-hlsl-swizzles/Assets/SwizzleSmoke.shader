Shader "Hidden/UnityShaderAda/HlslSwizzles"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "SwizzleA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "SwizzleSmoke.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectSwizzles(), 0, 1);
            }
            ENDCG
        }
    }
}
