Shader "Hidden/UnityShaderAda/DiagnosticBracket"
{
    SubShader
    {
        Pass
        {
            Name "DiagnosticProbe"
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            float4 vert(float4 position : POSITION) : SV_Position
            {
                return UnityObjectToClipPos(position);
            }

            float4 frag() : SV_Target
            {
                return float4(float2(1.0, 0.0], 1.0, 1.0);
            }
            ENDCG
        }
    }
}
