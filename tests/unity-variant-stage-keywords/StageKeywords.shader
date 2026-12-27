Shader "Hidden/UnityShaderAda/StageKeywords"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "StageKeywords"
            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_local_vertex _ VERTEX_FEATURE
            #pragma multi_compile_local_fragment _ FRAGMENT_FEATURE
            #include "UnityCG.cginc"

            struct Varyings
            {
                float4 position : SV_POSITION;
                float2 vertexFlags : TEXCOORD0;
            };

            Varyings Vert(appdata_img input)
            {
                Varyings output;
                output.position = UnityObjectToClipPos(input.vertex);
                output.vertexFlags = float2(0, 0);
                #if defined(VERTEX_FEATURE)
                output.vertexFlags.x = 1;
                #endif
                #if defined(FRAGMENT_FEATURE)
                output.vertexFlags.y = 1;
                #endif
                return output;
            }

            float4 Frag(Varyings input) : SV_Target
            {
                float2 fragmentFlags = float2(0, 0);
                #if defined(FRAGMENT_FEATURE)
                fragmentFlags.x = 1;
                #endif
                #if defined(VERTEX_FEATURE)
                fragmentFlags.y = 1;
                #endif
                return float4(input.vertexFlags, fragmentFlags);
            }
            ENDCG
        }
    }
}
