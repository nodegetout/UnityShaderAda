Shader "Hidden/UnityShaderAda/NestedOverloads"
{
    SubShader
    {
        Pass
        {
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            #include "NestedOverloads.hlsl"

            float4 frag(v2f_img input) : SV_Target
            {
                float scalar = Nested::Select(Nested::Make(2.0f)); // nested-scalar
                float vectorResult = Nested::Select(Nested::Relay(Nested::Make(float3(1.0f, 2.0f, 3.0f)))); // nested-vector
                float payload = Nested::Select(Nested::Wrap(Nested::Make(3.0f))); // nested-struct
                payload += Nested::Wrap(Nested::Make(3.0f)).tone; // nested-field
                return float4(float3(scalar, vectorResult, payload) / 255.0f, 1.0f);
            }
            ENDHLSL
        }
    }
}
