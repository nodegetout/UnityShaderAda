Shader "Hidden/UnityShaderAda/NamespaceBinding" {
    SubShader {
        Pass {
            Name "NamespaceBinding"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "NamespaceBindings.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                First::Payload first;
                Second::Payload second;
                First::Nested::Payload nested;
                first.firstValue = 2;
                second.secondValue = 4;
                nested.nestedValue = 5;
                float observed = 2 * (First::Shade + first.firstValue) + Second::Shade + second.secondValue
                    + nested.nestedValue + First::LocalShadow() + First::NamespaceShade();
                return float4(observed / 255.0, 1, 0, 1);
            }
            ENDHLSL
        }
    }
}
