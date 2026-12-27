Shader "Hidden/UnityShaderAda/QualifiedOverloads" {
    SubShader {
        Pass {
            Name "TypeSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #include "QualifiedOverloads.hlsl"

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float vectorTone = First::Shade(float2(1, 2));
                float scalarTone = First::Shade(1.0f);
                float laneTone = First::Shade(1u);
                float convertedTone = First::ConvertTone(int2(1, 2));
                return float4(vectorTone, scalarTone, laneTone, convertedTone) / 255.0;
            }
            ENDHLSL
        }
        Pass {
            Name "ScopeSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #include "QualifiedOverloads.hlsl"

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float secondTone = Second::Shade(1.0f);
                float nestedTone = First::Nested::Shade(1.0f);
                float defaultValue = First::Default(1.0f);
                float reopenedTone = First::ReadBack(1.0f);
                return float4(secondTone, nestedTone, defaultValue * 100, reopenedTone) / 255.0;
            }
            ENDHLSL
        }
    }
}
