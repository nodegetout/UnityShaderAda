Shader "Hidden/UnityShaderAda/FieldRefactorA"
{
    SubShader
    {
        Pass
        {
            Name "TintA"

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "SharedFields.hlsl"

            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target
            {
                PackedField direct;
                direct.tint = float4(1, 0, 0, 1);
                direct.secondaryTint = float4(0, 0, 0, 0);
                OtherField unrelated;
                unrelated.tint = float4(0, 0, 0, 0);
                return direct.tint + unrelated.tint; // direct.tint is also written in this comment.
            }
            ENDHLSL
        }
        Pass
        {
            Name "TintB"

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "SharedFields.hlsl"

            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target
            {
                FieldContainer container;
                container.entries[1].tint = float4(0, 1, 0, 1);
                container.entries[1].secondaryTint = float4(0, 0, 0, 0);
                return container.entries[1].tint;
            }
            ENDHLSL
        }
    }
}
