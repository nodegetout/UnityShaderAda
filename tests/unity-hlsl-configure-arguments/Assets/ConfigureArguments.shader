Shader "Hidden/UnityShaderAda/HlslConfigureArguments"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "ConfigureA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ParameterDefinition.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float shaderGain = 0.25f;
                float first = BlendEnergy(float(0.25f));
                float second = BlendEnergy(float(0.375f));
                float tail = BlendEnergy(float(0.375f));
                return float4(0, first + second + tail, 0, 1);
            }
            ENDCG
        }
    }
}
