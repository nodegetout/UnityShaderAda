Shader "Hidden/UnityShaderAssist/SurfaceSmoke"
{
    SubShader
    {
        CGPROGRAM
        #pragma surface surf Lambert
        struct Input { float3 worldPos; };
        void surf(Input IN, inout SurfaceOutput o)
        {
            o.Albedo = frac(IN.worldPos);
            o.Alpha = 1;
        }
        ENDCG
    }
}
