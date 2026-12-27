Shader "Hidden/UnityShaderAda/SymbolBinding" {
    SubShader {
        Pass {
            Name "SharedBinding"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "SymbolBindings.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                BindingPayload payload;
                payload.value = BINDING_SCALE(1);
                float observed = ReadBinding(2) + payload.value + BindingValue - 7;
                return float4(observed / 255.0, 1, 0, 1);
            }
            ENDCG
        }
        Pass {
            Name "IndependentBinding"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"

            static const float BindingValue = 3;
            struct BindingPayload { float value; };
            #define BINDING_SCALE(value) ((value) + 1)

            float4 frag(v2f_img input) : SV_Target {
                BindingPayload payload;
                payload.value = BINDING_SCALE(1);
                return float4((BindingValue + payload.value) / 255.0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
