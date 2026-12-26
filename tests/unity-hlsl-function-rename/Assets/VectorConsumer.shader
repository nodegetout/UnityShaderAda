Shader "Hidden/UnityShaderAda/VectorConsumer"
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
            #include "Geometry/Bridge.hlsl"

            float4 Vert(float4 position : POSITION) : SV_POSITION
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return VectorBridge();
            }
            ENDCG
        }
    }
}
