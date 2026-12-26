Shader "Hidden/UnityShaderAda/HlslUnusedAssignments"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "AssignmentA"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
            #include "UnityCG.cginc"
            #include "UnusedAssignments.hlsl"

            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(0, InspectAssignments(0.25), 0, 1);
            }
            ENDCG
        }
    }
}
