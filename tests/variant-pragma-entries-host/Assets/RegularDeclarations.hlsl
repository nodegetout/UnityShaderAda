struct HeaderVaryings
{
    float4 position : SV_Position;
    float2 payload : TEXCOORD0;
};

HeaderVaryings HeaderVert(float4 position : POSITION)
{
    HeaderVaryings result;
    result.position = position;
    result.payload = float2(0, 1);
    return result;
}

float4 Shade(float2 payload)
{
    return float4(payload, 0, 1);
}
