#ifndef ADA_CONSTRUCTOR_COMPONENTS_INCLUDED
#define ADA_CONSTRUCTOR_COMPONENTS_INCLUDED

float InspectConstructorComponents()
{
    float4 channels = float4(float2(0.25, 0.25), float2(0.25, 0.25));
    float4 swizzleMixed = float4(channels.xy, channels.z, channels.w);
    float4 nested = float4(float2(channels.x, channels.y), float2(channels.z, channels.w));
    float2x2 mixed = float2x2(float2(1.0, 0.0), channels.xy);
    float4 vectorCast = (float4)0.25;
    float2x2 matrixCast = (float2x2)0.25;
    return 0.5 * (nested.x + swizzleMixed.z) + mixed[1][1] + vectorCast.x + matrixCast[0][0];
}

#endif
