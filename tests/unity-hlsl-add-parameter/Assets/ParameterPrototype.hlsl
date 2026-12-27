#ifndef ADA_ADD_PARAMETER_PROTOTYPE_INCLUDED
#define ADA_ADD_PARAMETER_PROTOTYPE_INCLUDED

float ScaleEnergy(float value);
float ScaleEnergy(float2 tint, float2 extra, float multiplier);
float BiasEnergy(float value, float bias = 0.25f);

#endif
