#ifndef ADA_SIGNATURE_DEFINITION_INCLUDED
#define ADA_SIGNATURE_DEFINITION_INCLUDED

#include "SignaturePrototype.hlsl"

float CombineSignature(float amount, float2 tint)
{
    return amount + tint.y;
}

float CombineSignature(float2 tint, float2 extra)
{
    return tint.x + extra.y;
}

#endif
