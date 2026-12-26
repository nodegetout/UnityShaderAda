Shader "Hidden/UnityShaderAda/CBufferFormatSmoke"
{
    Properties
    {
        _Tint ("Tint", Color) = (0, 0, 0, 1)
    }
    SubShader
    {
        Pass
        {
            Name "CBufferSmoke"
            Cull Off
            ZWrite Off
            ZTest Always
            CGPROGRAM
                #pragma vertex vert_img
                #pragma fragment frag
                #include "UnityCG.cginc"

                CBUFFER_START(UnityPerMaterial)
                float4 _Tint;
                CBUFFER_END

                float4 frag(v2f_img input) : SV_Target
                {
                    return _Tint;
                }
            ENDCG
        }
    }
}
