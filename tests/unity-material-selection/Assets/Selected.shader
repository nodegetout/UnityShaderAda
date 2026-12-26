Shader "Hidden/UnityShaderAda/SelectedMaterials"
{
    SubShader { Pass {
        HLSLPROGRAM
        #pragma vertex Vert
        #pragma fragment Frag
        #pragma shader_feature_local _ SELECTED_RED
        #pragma shader_feature_local _ SELECTED_BLUE
        float4 Vert(float4 vertex : POSITION) : SV_POSITION { return vertex; }
        #if defined(SELECTED_RED)
        float4 MaterialTint() { return float4(1, 0, 0, 1); }
        #elif defined(SELECTED_BLUE)
        float4 MaterialTint() { return float4(0, 0, 1, 1); }
        #else
        float4 MaterialTint() { return float4(0, 0, 0, 1); }
        #endif
        float4 Frag() : SV_Target { return MaterialTint(); }
        ENDHLSL
    } }
}
