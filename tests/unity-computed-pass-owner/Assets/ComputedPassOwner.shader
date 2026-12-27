Shader "Hidden/UnityShaderAda/ComputedPassOwner" {
    SubShader {
        Pass {
            Name "ObjectOwner"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #define OWNER_VALUE 17
            #define OWNER_HEADER "SharedOwner.hlsl"
            #include OWNER_HEADER
            float4 frag(v2f_img input) : SV_Target {
                return float4(ReadOwner() / 255.0, 1, 0, 1);
            }
            ENDCG
        }
        Pass {
            Name "VariantOwner"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ ROUTE_SHARED
            #include "UnityCG.cginc"
            #define OWNER_VALUE 29
            #define STRINGIFY(path) #path
            #if defined(ROUTE_SHARED)
                #include STRINGIFY(SharedOwner.hlsl)
            #else
                #include STRINGIFY(FallbackOwner.hlsl)
            #endif
            float4 frag(v2f_img input) : SV_Target {
                return float4(ReadOwner() / 255.0, 1, 0, 1);
            }
            ENDCG
        }
        Pass {
            Name "Independent"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            float4 frag(v2f_img input) : SV_Target {
                return float4(11 / 255.0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
