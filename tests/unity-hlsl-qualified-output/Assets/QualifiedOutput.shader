Shader "Hidden/UnityShaderAda/QualifiedOutput" {
    SubShader {
        Pass {
            Name "OutputSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #include "QualifiedOutput.hlsl"

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                float inputValue = 1.0f;
                float2 outputValue = float2(0, 0);
                uint lane = 3u;
                float4 swizzleValue = float4(4, 0, 0, 8);
                float inputTone = First::Choose(inputValue);
                First::Choose(outputValue);
                First::Choose(lane);
                First::Choose(swizzleValue.yz);
                float swizzleTone = dot(swizzleValue, float4(1, 1, 1, 1));
                return float4(inputTone, outputValue.y, lane, swizzleTone) / 255.0;
            }
            ENDHLSL
        }
    }
}
