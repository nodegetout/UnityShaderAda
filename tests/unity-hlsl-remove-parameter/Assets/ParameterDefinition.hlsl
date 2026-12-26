#ifndef ADA_PARAMETER_DEFINITION_INCLUDED
#define ADA_PARAMETER_DEFINITION_INCLUDED

#include "ParameterPrototype.hlsl"

float AdjustEnergy(float value, float spare)
{
    return value;
}

float AdjustEnergy(float2 tint, float2 extra)
{
    return tint.x + extra.y;
}

#endif
