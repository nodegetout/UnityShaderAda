Shader "Hidden/UnityShaderAda/ConcatBefore" {
    SubShader {
        Pass {
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            float4 frag(v2f_img input) : SV_Target { return float4(0, 1, 0, 1); }
            ENDCG
        }
    }
}
