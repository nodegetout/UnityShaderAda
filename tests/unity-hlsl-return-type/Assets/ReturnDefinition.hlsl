#ifndef ADA_RETURN_TYPE_DEFINITION_INCLUDED
#define ADA_RETURN_TYPE_DEFINITION_INCLUDED

#include "ReturnPrototype.hlsl"

int ReturnEnergy(int amount)
{
    if (amount > 0)
    {
        return float(amount) + 0.75f;
    }

    return float(-amount) + 0.5f;
}

float ReturnEnergy(float2 sampleValue)
{
    return sampleValue.x + sampleValue.y;
}

float Consume(int value)
{
    return float(value) * 0.25f;
}

float Consume(float value)
{
    return value * 0.125f;
}

#endif
