Shader "Hidden/UnityShaderAda/NativeRenderDocFixture"
{
    Properties
    {
        _OffsetX ("Clip X offset", Float) = 0
        _Tint ("Solid RGBA", Vector) = (1, 0, 0, 1)
    }
    SubShader
    {
        Pass
        {
            Name "FixturePass"
            Cull Off
            ZWrite Off
            ZTest Always
            Blend Off

            CGPROGRAM
            #pragma target 4.0
            #pragma vertex fixtureVert
            #pragma fragment fixtureFrag
            #pragma enable_d3d11_debug_symbols

            float _OffsetX;
            float4 _Tint;

            float4 fixtureVert(float3 position : POSITION) : SV_POSITION
            {
                float shiftedX = position.x + _OffsetX;
                return float4(shiftedX, position.y, 0.5, 1.0);
            }

            float4 fixtureFrag() : SV_Target
            {
                float4 solid = _Tint;
                return solid;
            }
            ENDCG
        }
    }
}
