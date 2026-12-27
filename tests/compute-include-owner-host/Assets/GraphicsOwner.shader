Shader "Hidden/UnityShaderAda/GraphicsKernelShared"
{
    SubShader
    {
        Pass
        {
            Name "GraphicsOwner"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #define OWNER_GRAPHICS 1
            #include "KernelShared.hlsl"
            float4 vert(float4 position : POSITION) : SV_POSITION { return position; }
            float4 frag() : SV_Target { return float4(ReadOwner(), 0, 0, 1); }
            ENDHLSL
        }
    }
}
