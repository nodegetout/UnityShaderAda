#ifndef ADA_NAVIGATION_SHARED_INCLUDED
#define ADA_NAVIGATION_SHARED_INCLUDED

struct NavigationPayload
{
    float4 tint;

    float4 ReadTint()
    {
        return tint;
    }
};

float4 NavigationColor(float4 inputTint)
{
    NavigationPayload payload;
    payload.tint = inputTint;
    return payload.ReadTint();
}

#endif
