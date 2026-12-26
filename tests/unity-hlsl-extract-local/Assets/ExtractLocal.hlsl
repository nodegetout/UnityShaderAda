#ifndef ADA_EXTRACT_LOCAL_INCLUDED
#define ADA_EXTRACT_LOCAL_INCLUDED

float Choose(float value)
{
    return value + 1.0f;
}

float Choose(uint value)
{
    return value == 1u ? 0.5f : 0.0f;
}

float InspectExtract(float inputValue)
{
    float first = inputValue + 0.25f;
    float second = inputValue + 0.25f;
    return first + second + Choose((uint)(1.75f));
}

#endif
