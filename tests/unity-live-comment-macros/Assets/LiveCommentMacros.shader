Shader "Hidden/UnityShaderAda/LiveCommentMacros" {
    SubShader {
        Pass {
            Name "LiveA"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            //! ADA_LIVE;ADA_LEVEL:2
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "LiveCommentMacros.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                return float4(ReadLiveTone() / 255.0, 1, 0, 1);
            }
            ENDCG
        }
        Pass {
            Name "LiveB"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            //! ADA_LEVEL:1
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #include "LiveCommentMacros.hlsl"

            float4 frag(v2f_img input) : SV_Target {
                return float4((ReadLiveTone() + 4) / 255.0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
