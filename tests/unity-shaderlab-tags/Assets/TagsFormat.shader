Shader "Hidden/UnityShaderAda/TagsFormatSmoke"
{
    SubShader
    {
        Tags {
            "Queue" = "Geometry"
            "RenderType" = "Opaque"
            "AdaTag" = "SubShader Value"
        }
        Pass
        {
            Name "TagsSmoke"
            Tags {
                "LightMode" = "Always"
                "AdaPassTag" = "Pass Value"
            }
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            float4 vert(float4 position : POSITION) : SV_Position
            {
                return position;
            }
            float4 frag() : SV_Target
            {
                return float4(1, 0, 1, 1);
            }
            ENDCG
        }
    }
}
