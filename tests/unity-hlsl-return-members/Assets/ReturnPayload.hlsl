#ifndef ADA_RETURN_PAYLOAD_INCLUDED
#define ADA_RETURN_PAYLOAD_INCLUDED

struct ReturnNested
{
    float4 nestedTint;
};

struct ReturnPayload
{
    float4 returnedColor;
    ReturnNested inner;
};

struct AlternatePayload
{
    float4 alternateColor;
};

ReturnPayload BuildPayload(float magnitude)
{
    ReturnPayload payload;
    payload.returnedColor = float4(magnitude, 0, 0, 1);
    payload.inner.nestedTint = float4(0, magnitude * 0.25, 0, 1);
    return payload;
}

AlternatePayload BuildPayload(float2 magnitude)
{
    AlternatePayload payload;
    payload.alternateColor = float4(0, 0, magnitude.x / magnitude.y, 1);
    return payload;
}

ReturnPayload MakePayload()
{
    return BuildPayload(0.25);
}

#endif
