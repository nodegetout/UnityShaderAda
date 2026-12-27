Shader "Hidden/UnityShaderAda/SurfaceEntries"
{
    SubShader
    {
        CGPROGRAM
        #pragma surface Paint Lambert vertex:Adjust finalcolor:Tint

        struct Input
        {
            float3 worldPos;
        };

        void Adjust(inout appdata_full vertexData)
        {
            vertexData.vertex.xyz += float3(0, 0.01, 0);
        }

        void Paint(Input inputData, inout SurfaceOutput outputData)
        {
            outputData.Albedo = frac(inputData.worldPos);
            outputData.Alpha = 1;
        }

        void Tint(Input inputData, SurfaceOutput outputData, inout fixed4 color)
        {
            color.rgb = saturate(color.rgb);
        }
        ENDCG
    }
}
