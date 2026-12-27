Shader "Hidden/UnityShaderAda/QualifiedVariant" {
    SubShader {
        Pass {
            Name "VariantA"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            //! MODE:1
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #if MODE == 2
            #define HEADER "VariantSecondary.hlsl"
            #else
            #define HEADER "VariantPrimary.hlsl"
            #endif
            #include HEADER

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float scalarShade = Scope::Shade(1.0f); // A_SCALAR
                float vectorShade = Scope::Shade(float2(1, 2)); // A_VECTOR
                return float4(scalarShade, vectorShade, 0, 255) / 255.0;
            }
            ENDHLSL
        }
        Pass {
            Name "VariantB"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            //! MODE:2
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #if MODE == 2
            #define HEADER "VariantSecondary.hlsl"
            #else
            #define HEADER "VariantPrimary.hlsl"
            #endif
            #include HEADER

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float scalarShade = Scope::Shade(1.0f); // B_SCALAR
                float vectorShade = Scope::Shade(float2(1, 2)); // B_VECTOR
                return float4(scalarShade, vectorShade, 0, 255) / 255.0;
            }
            ENDHLSL
        }
    }
}
