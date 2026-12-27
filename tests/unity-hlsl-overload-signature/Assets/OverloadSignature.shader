Shader "Hidden/UnityShaderAda/OverloadSignature" {
    SubShader {
        Pass {
            Name "TypeSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "OverloadSignatures.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                float vectorTone = SelectTone(float2(1, 2));
                float scalarTone = SelectTone(1.0f);
                float laneTone = SelectTone(1u);
                float partialTone = SelectPartial(float2(1, 2), 0.5f);
                return float4(vectorTone, scalarTone, laneTone, partialTone) / 255.0;
            }
            ENDHLSL
        }
        Pass {
            Name "DefaultSelection"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma target 4.5
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "OverloadSignatures.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                float scalarDefault = SelectWithDefault(1.0f);
                float vectorDefault = SelectWithDefault(float2(1, 2));
                float explicitBias = SelectWithDefault(1.0f, 0.5f);
                return float4(scalarDefault * 100, vectorDefault * 100, explicitBias * 100, 255) / 255.0;
            }
            ENDHLSL
        }
    }
}
