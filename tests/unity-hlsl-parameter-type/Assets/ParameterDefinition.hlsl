#ifndef ADA_PARAMETER_TYPE_DEFINITION_INCLUDED
#define ADA_PARAMETER_TYPE_DEFINITION_INCLUDED

#include "ParameterPrototype.hlsl"

float MigrateEnergy(int amount)
{
    return float(amount / 2) * 0.25f;
}

float MigrateEnergy(float2 amount)
{
    return amount.x + amount.y;
}

#endif
