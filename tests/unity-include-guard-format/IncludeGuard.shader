Shader "Hidden/UnityShaderAda/IncludeGuardOriginal"
{
    Properties
    {
        _Tint ("Tint", Color) = (0, 0, 0, 1)
    }
    SubShader
    {
        Pass
        {
            Name "IncludeGuard"
            Cull Off ZWrite Off ZTest Always
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma multi_compile_local _ USE_ALT
            #include "UnityCG.cginc"
            #include "Guard.original.hlsl"
            #include "Guard.original.hlsl"

            float4 frag(v2f_img input) : SV_Target
            {
                return lerp(_Tint, float4(0, 1, 0, 1), GetValue());
            }
            ENDCG
        }
    }
}
