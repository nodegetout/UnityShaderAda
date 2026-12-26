Shader "Hidden/UnityShaderAda/HlslUnusedLocals"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "UnusedA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "UnusedLocals.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectLocals(0.75), 0, 1);
            }
            ENDCG
        }
    }
}
