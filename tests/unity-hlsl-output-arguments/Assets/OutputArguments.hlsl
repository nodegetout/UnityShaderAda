#ifndef ADA_OUTPUT_ARGUMENTS_INCLUDED
#define ADA_OUTPUT_ARGUMENTS_INCLUDED

void SetTone(out float tone)
{
    tone = 0.25;
}

void Bump(inout float tone)
{
    tone += 0.25;
}

void SetPair(out float2 pair)
{
    pair = float2(0.25, 0.25);
}

float InspectOutputArguments()
{
    float tone;
    SetTone(tone);
    Bump(tone);
    float4 lanes = float4(0, 0, 0, 0);
    SetPair(lanes.xy);
    float sine, cosine;
    sincos(0.0, sine, cosine);
    return (tone + lanes.x + lanes.y + sine) * cosine;
}

#endif
