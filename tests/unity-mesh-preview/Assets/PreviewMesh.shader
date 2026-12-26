Shader "Hidden/UnityShaderAda/MeshPreviewSmoke"
{
    Properties
    {
        _Tint ("Tint", Color) = (1, 0, 0, 1)
    }
    SubShader
    {
        Cull Off
        Pass
        {
            Name "PREVIEW"
            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"

            float4 _Tint;

            float4 Vert(float4 position : POSITION) : SV_Position
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return _Tint;
            }
            ENDCG
        }
    }
}
