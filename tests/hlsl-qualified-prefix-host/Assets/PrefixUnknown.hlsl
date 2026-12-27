namespace First
{
    float Mix(float2 vectorTone, float strength) { return vectorTone.x * strength; }
    float Mix(float scalarTone, float strength) { return scalarTone * strength; }
}

namespace Second
{
    float Mix(float2 otherTone, float strength) { return otherTone.y * strength; }
}

float TestUnknown()
{
    return First::Mix(ExternalTone(), 0.5f);
}
