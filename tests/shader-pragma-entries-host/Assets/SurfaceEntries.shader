Shader "Hidden/UnityShaderAda/SurfaceEntries"
{
    SubShader
    {
        CGPROGRAM
        #pragma surface Paint Lambert vertex:Adjust finalcolor:Tint alpha:fade exclude_path:deferred keepalpha
        struct Input { float2 uv_MainTex; };
        #include "SurfaceModifiers.cginc"

        float MaterialValue;
        #define FEATURE_VALUE 1

        void Paint(Input data, inout SurfaceOutput output) { output.Albedo = 1; }
        void AdjustLocal(inout appdata_full vertex) { vertex.vertex.w = 1; }
        void TintLocal(Input data, SurfaceOutput output, inout fixed4 color) { color.a = 1; }
        ENDCG
    }
    SubShader
    {
        CGPROGRAM
        #pragma surface Paint Lambert vertex:Adjsut finalcolor:Tnit alpha:fade exclude_path:deferred keepalpha
        struct Input { float2 uv_MainTex; };
        #include "SurfaceModifiers.cginc"
        void Paint(Input data, inout SurfaceOutput output) { output.Albedo = 1; }
        ENDCG
    }
    SubShader
    {
        CGPROGRAM
        #pragma surface Paint Lambert vertex:Adjust finalcolor:Tint alpha:fade exclude_path:deferred keepalpha
        struct Input { float2 uv_MainTex; };
        void Paint(Input data, inout SurfaceOutput output) { output.Albedo = 1; }
        ENDCG
    }
}
