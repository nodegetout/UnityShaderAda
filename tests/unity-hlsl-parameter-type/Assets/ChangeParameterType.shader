Shader "Hidden/UnityShaderAda/HlslChangeParameterType"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "TypeA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "ParameterDefinition.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                float energy = MigrateEnergy(int(3)) + MigrateEnergy(int(5))
                    + MigrateEnergy(float2(0.125f, 0.125f));
                return float4(0, abs(energy - 1.0f) < 0.001f ? 1.0f : 0.0f, 0, 1);
            }
            ENDCG
        }
    }
}
