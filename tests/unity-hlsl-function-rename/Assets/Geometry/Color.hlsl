#ifndef ADA_FIXTURE_COLOR
#define ADA_FIXTURE_COLOR

float4 ShadeResult(float value)
{
    return float4(value, 0.0, 0.0, 1.0);
}

float4 ShadeResult(float4 color)
{
    return color;
}

float4 ScalarBridge()
{
    return ShadeResult(1.0);
}

#endif
