Shader "Hidden/UnityShaderAda/ScalarConsumer"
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
            #include "Geometry/Color.hlsl"

            float4 Vert(float4 position : POSITION) : SV_POSITION
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return 0.5 * ScalarBridge() + 0.5 * ShadeResult(1.0);
            }
            ENDCG
        }
    }
}
