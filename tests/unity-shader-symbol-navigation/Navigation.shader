Shader "Hidden/UnityShaderAda/SymbolNavigation"
{
    Properties
    {
        _NavigationTint ("Navigation Tint", Color) = (1, 0, 0, 1)
    }
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "Navigation"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment NavigationFragment
            #include "UnityCG.cginc"
            #include "NavigationShared.hlsl"

            float4 _NavigationTint;

            float4 NavigationFragment(v2f_img input) : SV_Target
            {
                return NavigationColor(_NavigationTint);
            }
            ENDCG
        }
    }
}
