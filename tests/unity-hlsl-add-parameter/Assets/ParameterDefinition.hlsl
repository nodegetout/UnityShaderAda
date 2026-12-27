#ifndef ADA_ADD_PARAMETER_DEFINITION_INCLUDED
#define ADA_ADD_PARAMETER_DEFINITION_INCLUDED

#include "ParameterPrototype.hlsl"

float ScaleEnergy(float value)
{
    return value;
}

float ScaleEnergy(float2 tint, float2 extra, float multiplier)
{
    return (tint.x + extra.y) * multiplier;
}

float BiasEnergy(float value, float bias)
{
    return value + bias;
}

#endif
