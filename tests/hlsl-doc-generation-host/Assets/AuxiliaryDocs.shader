Shader "Hidden/UnityShaderAda/AuxiliaryDocs"
{
    Properties
    {
        //
        _GeneratedGain ("Gain", Float) = 1
        /// <summary>Gain applied to the final color.</summary>
        _DocumentedGain ("Documented Gain", Float) = 1
    }
    SubShader
    {
        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            //
            #define GENERATED_SCALE(value, gain) ((value) * (gain))
            /**
             * @brief Applies the gain to the selected channel.
             * @param value Channel intensity.
             */
            #define DOCUMENTED_SCALE(value, gain) ((value) * (gain))
            float4 Vert(float4 position : POSITION) : SV_POSITION { return position; }
            float4 Frag() : SV_Target { return float4(DOCUMENTED_SCALE(0.5, 1), 0, 0, 1); }
            ENDHLSL
        }
    }
}
