Shader "Hidden/UnityShaderAda/ShapeLiveMacros"
{
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            //! ADA_LEVEL:1
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Vert(float4 position : POSITION) : SV_Position { return position; }

            float4 Frag() : SV_Target
            {
                float2 shortVector = float2(0.0, 1.0);
                float4 stable = shortVector;

                #if ADA_LEVEL == 2
                float4 conditional = shortVector;
                #else
                float4 conditional = 0.0;
                #endif

                #if defined(SHADER_API_METAL)
                if (shortVector) conditional = 1.0;
                #else
                while (shortVector) conditional = 0.0;
                #endif

                return conditional + stable;
            }
            ENDHLSL
        }
    }
}
