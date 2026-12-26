Shader "Hidden/UnityShaderAda/HlslDocumentation"
{
    SubShader
    {
        Pass
        {
            Name "A"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_local _ DOCUMENTED_FEATURE
            #include "Documented.hlsl"

            #if defined(DOCUMENTED_FEATURE)
            /// @brief Feature-on branch adds a bias.
            float FeatureHelper(float value) { return value + 1; }
            #else
            /// @brief Default branch returns the input.
            float FeatureHelper(float value) { return value; }
            #endif

            /*!
             * @brief First pass helper offsets brightness.
             * @param localValue First pass input.
             * @return First pass output.
             */
            float PassHelper(float localValue) { return localValue + 1; }

            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target
            {
                float brightness = ApplyBrightness(0.4) + FeatureHelper(0.3);
                float calibrated = Calibrate(0.6);
                float adjusted = PassHelper(0.8);
                return float4(brightness, calibrated, adjusted, 1);
            }
            ENDHLSL
        }
        Pass
        {
            Name "B"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            /// @brief Second pass helper scales brightness.
            /// @param localValue Second pass input.
            /// @return Second pass output.
            float PassHelper(float localValue) { return localValue * 2; }

            float4 vert(float4 position : POSITION) : SV_Position { return position; }
            float4 frag() : SV_Target
            {
                float adjusted = PassHelper(0.9);
                return float4(adjusted, adjusted, adjusted, 1);
            }
            ENDHLSL
        }
    }
}
