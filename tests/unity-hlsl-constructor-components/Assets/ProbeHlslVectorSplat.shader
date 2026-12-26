Shader "Hidden/UnityShaderAda/HlslConstructorComponentsProbeHlslVectorSplat"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "Probe"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag

            float4 Vert(float4 position : POSITION) : SV_Position { return position; }

            float4 Frag() : SV_Target
            {
                float4 value = float4(0.25); // CONSTRUCTOR_UNDER_TEST
                return value;
            }
            ENDHLSL
        }
    }
}
