Shader "Hidden/UnityShaderAda/BuiltinGood"
{
    SubShader
    {
        Pass
        {
            Name "IntrinsicSmoke"
            Cull Off
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            float4 vert(float4 position : POSITION) : SV_Position
            {
                return position;
            }

            float4 frag() : SV_Target
            {
                float value = lerp(0.0, 1.0, 0.5);
                float scale = dot(float2(1.0, 2.0), float2(3.0, 4.0));
                return float4(value, scale, 0.0, 1.0);
            }
            ENDHLSL
        }
    }
}
