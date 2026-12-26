#ifndef ADA_INLINE_LOCAL_INCLUDED
#define ADA_INLINE_LOCAL_INCLUDED

float Choose(float value)
{
    return value + 1.0;
}

float Choose(uint value)
{
    return 0.25 * value;
}

void WriteQuarter(out float value)
{
    value = 0.25;
}

float InspectInline(float inputValue)
{
    const float gain = (inputValue + 0.25) * (2.0 - 1.0);
    uint lane = 1.75;
    float control = 0.0;
    control++;
    float stored;
    WriteQuarter(stored);
    return gain + gain + Choose(lane) + control * stored;
}

#endif
