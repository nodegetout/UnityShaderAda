namespace Ambiguous
{
    float Probe(float2 value) { return value.x; }
    float Probe(float3 value) { return value.x; }
}

float TestAmbiguous(float supplied)
{
    return Ambiguous::Probe(supplied);
}

float TestExact()
{
    return Ambiguous::Probe(float2(0, 1));
}
