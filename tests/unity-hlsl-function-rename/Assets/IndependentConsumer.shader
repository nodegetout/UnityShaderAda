Shader "Hidden/UnityShaderAda/IndependentConsumer"
{
    SubShader
    {
        Pass
        {
            Name "FunctionRename"
            ZWrite Off
            ZTest Always
            Cull Off

            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"
            float4 ShadeResult(float value) { return float4(0.0, 0.0, value, 1.0); }

            float4 Vert(float4 position : POSITION) : SV_POSITION
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return ShadeResult(1.0);
            }
            ENDCG
        }
    }
}
