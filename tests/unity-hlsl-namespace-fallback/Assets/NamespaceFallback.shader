Shader "Hidden/UnityShaderAda/NamespaceFallback" {
    SubShader {
        Pass {
            Name "FallbackSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #include "NamespaceFallback.hlsl"

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float absolute = ::A::B::Shade(1.0f); // SHADER_ROOT
                return float4(MissingNested::Read(), MissingMember::Read(), LocalMatch::Read(), absolute) / 255.0;
            }
            ENDHLSL
        }
    }
}
