Shader "Hidden/UnityShaderAda/HlslLocalRenameSmoke"
{
    SubShader
    {
        Pass
        {
            Name "LocalRename"
            ZWrite Off
            ZTest Always
            Cull Off

            CGPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "Shared.hlsl"

            struct PixelData
            {
                float shade;
            };

            float4 EvaluateMain(float shade)
            {
                PixelData data;
                data.shade = shade;
                float green = 1.0;
                {
                    float shade = 1.0 - data.shade;
                    green = shade;
                }

                float blue = 0.0;
                for (int index = 0; index < 2; ++index)
                {
                    blue += index;
                }
                return float4(shade, green, blue * IncludeShade(0.0), 1.0);
            }

            float4 Vert(float4 position : POSITION) : SV_POSITION
            {
                return UnityObjectToClipPos(position);
            }

            float4 Frag() : SV_Target
            {
                return EvaluateMain(1.0);
            }
            ENDCG
        }
    }
}
