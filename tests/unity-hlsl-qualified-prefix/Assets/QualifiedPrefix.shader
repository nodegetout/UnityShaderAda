Shader "Hidden/UnityShaderAda/QualifiedPrefix" {
    SubShader {
        Pass {
            Name "PrefixSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #include "QualifiedPrefix.hlsl"

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float2 localVector = float2(1, 2);
                float localScalar = 1.0f;
                float vectorTone = First::Mix(localVector, 0.5f);
                float scalarTone = First::Mix(localScalar, 0.5f);
                float otherTone = Second::Mix(localVector, 0.5f);
                return float4(vectorTone, scalarTone, otherTone, 255) / 255.0;
            }
            ENDHLSL
        }
    }
}
