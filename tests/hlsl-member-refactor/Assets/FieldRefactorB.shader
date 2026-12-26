Shader "Hidden/UnityShaderAda/FieldRefactorB"
{
    SubShader
    {
        Pass
        {
            Name "TintC"

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "SharedFields.hlsl"

            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target
            {
                PackedField values[2];
                values[0].tint = float4(0, 0, 1, 1);
                values[0].secondaryTint = float4(0, 0, 0, 0);
                return values[0].tint * ReadPacked(values[0]);
            }
            ENDHLSL
        }
    }
}
