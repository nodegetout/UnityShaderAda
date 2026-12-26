Shader "Hidden/UnityShaderAda/PlatformStageSmoke"
{
    SubShader
    {
        Pass
        {
            Name "PlatformStage"
            ZWrite Off
            ZTest Always
            Cull Off

            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"

            #if defined(SHADER_STAGE_VERTEX) && !defined(SHADER_STAGE_FRAGMENT)
                float VertexTint() { return 1.0; }
            #else
                float VertexTint() { return 0.0; }
            #endif

            #if defined(SHADER_STAGE_FRAGMENT) && !defined(SHADER_STAGE_VERTEX)
                float FragmentTint() { return 1.0; }
            #else
                float FragmentTint() { return 0.0; }
            #endif

            #if defined(SHADER_API_METAL) && !defined(SHADER_API_VULKAN)
                float PlatformTint() { return 1.0; }
            #elif defined(SHADER_API_VULKAN)
                float PlatformTint() { return 0.5; }
            #else
                float PlatformTint() { return 0.0; }
            #endif

            struct Varyings
            {
                float4 position : SV_POSITION;
                float vertexTint : TEXCOORD0;
            };

            Varyings Vert(float4 position : POSITION)
            {
                Varyings output;
                output.position = UnityObjectToClipPos(position);
                output.vertexTint = VertexTint();
                return output;
            }

            float4 Frag(Varyings inputData) : SV_Target
            {
                return float4(inputData.vertexTint, FragmentTint(), PlatformTint(), 1.0);
            }
            ENDCG
        }
    }
}
