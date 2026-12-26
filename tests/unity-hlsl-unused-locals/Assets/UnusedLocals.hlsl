#ifndef ADA_UNUSED_LOCALS_INCLUDED
#define ADA_UNUSED_LOCALS_INCLUDED

float Bump(inout float value)
{
    value += 0.25;
    return value;
}

float InspectLocals(float input)
{
    float removeMe = 1.0;
    float neverRead = input;
    neverRead = 2.0;
    float kept = input;
    float trigger = Bump(kept);
    return kept;
}

#endif
