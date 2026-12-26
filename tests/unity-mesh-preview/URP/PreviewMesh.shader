Shader "Hidden/UnityShaderAda/MeshPreviewSmoke"
{
    Properties
    {
        _Tint ("Tint", Color) = (1, 0, 0, 1)
    }
    SubShader
    {
        Tags { "RenderPipeline" = "UniversalPipeline" "RenderType" = "Opaque" }
        Cull Off
        Pass
        {
            Name "PREVIEW"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Tint;
            CBUFFER_END

            float4 Vert(float3 positionOS : POSITION) : SV_Position
            {
                return TransformObjectToHClip(positionOS);
            }

            float4 Frag() : SV_Target
            {
                return _Tint;
            }
            ENDHLSL
        }
    }
}
