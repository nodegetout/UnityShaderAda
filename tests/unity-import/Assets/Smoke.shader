Shader "Hidden/UnityShaderAssist/ImportSmoke"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "SmokeColor.hlsl"

            float4 Vert(float4 position : POSITION) : SV_POSITION
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return SmokeColor();
            }
            ENDHLSL
        }
    }
}
