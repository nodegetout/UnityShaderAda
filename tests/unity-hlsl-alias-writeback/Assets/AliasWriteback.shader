Shader "Hidden/UnityShaderAda/AliasWriteback" {
    SubShader {
        Pass {
            Name "AliasSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex Vert
            #pragma fragment frag
            #include "AliasWriteback.hlsl"

            struct Varyings { float4 position : SV_POSITION; };
            Varyings Vert(float4 position : POSITION) {
                Varyings output;
                output.position = position;
                return output;
            }

            float4 frag(Varyings input) : SV_Target {
                Links::CrossAlias localTone = Links::CrossAlias(1, 2);
                int outputValue = 3;
                int updateValue = 3;
                float vectorShade = Scope::Shade(localTone);
                float scalarShade = Scope::Shade(1.0f);
                Scope::Write(outputValue);
                Scope::Update(updateValue);
                return float4(vectorShade, scalarShade, outputValue, updateValue) / 255.0;
            }
            ENDHLSL
        }
    }
}
