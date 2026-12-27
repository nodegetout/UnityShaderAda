Shader "Hidden/UnityShaderAda/ConcatBefore"
{
    SubShader
    {
        Pass
        {
            Name "FORWARD"
            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"

            float4 Vert(float4 position : POSITION) : SV_POSITION
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return float4(0.25, 0.5, 1.0, 1.0);
            }
            ENDCG
        }
    }
}
