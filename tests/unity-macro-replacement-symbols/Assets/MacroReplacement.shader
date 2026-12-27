Shader "Hidden/UnityShaderAda/MacroReplacement" {
    SubShader {
        Pass {
            Name "Before"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "MacroReplacement.hlsl"
            float4 frag(v2f_img input) : SV_Target {
                float observed = ReadBefore() + ALIAS - 17;
                return float4(observed / 255.0, 1, 0, 1);
            }
            ENDCG
        }
        Pass {
            Name "After"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "MacroReplacement.hlsl"
            float4 frag(v2f_img input) : SV_Target {
                float observed = ReadAfter() + FORWARD_ALIAS() - 17;
                return float4(observed / 255.0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
