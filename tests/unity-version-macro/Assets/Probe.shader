Shader "Hidden/UnityShaderAda/VersionMacroProbe"
{
    SubShader { Pass {
        HLSLPROGRAM
        #pragma vertex Vert
        #pragma fragment Frag
        #define ADA_JOIN_IMPL(left, right) left ## right
        #define ADA_JOIN(left, right) ADA_JOIN_IMPL(left, right)
        float4 Vert(float4 position : POSITION) : SV_POSITION { return position; }
        float4 Frag() : SV_Target { return ADA_JOIN(ADA_UNITY_VERSION_, UNITY_VERSION); }
        ENDHLSL
    } }
}
