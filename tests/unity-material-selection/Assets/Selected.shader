Shader "Hidden/UnityShaderAda/SelectedMaterials"
{
    SubShader { Pass {
        HLSLPROGRAM
        #pragma vertex Vert
        #pragma fragment Frag
        #pragma shader_feature_local _ SELECTED_RED
        #pragma shader_feature_local _ SELECTED_BLUE
        float4 Vert(float4 vertex : POSITION) : SV_POSITION { return vertex; }
        float4 Frag() : SV_Target { return float4(0, 0, 0, 1); }
        ENDHLSL
    } }
}
