#ifndef ADA_SWIZZLE_SMOKE_INCLUDED
#define ADA_SWIZZLE_SMOKE_INCLUDED

float InspectSwizzles()
{
    float4 lanes = float4(0, 0, 0.25, 0.25);
    lanes.xy = float2(0.25, 0.25);
    float4 channels = lanes.wzyx;
    float2 repeated = lanes.rr;
    float2x2 matrixValue = float2x2(0.25, 0.5, 0.25, 0.75);
    float2 zeroBased = matrixValue._m00_m11;
    float2 oneBased = matrixValue._12_21;
    return channels.x + repeated.x + zeroBased.x + oneBased.y;
}

#endif
