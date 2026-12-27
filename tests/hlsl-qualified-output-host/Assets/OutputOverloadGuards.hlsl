namespace Guard
{
    float Choose(in float value) { return value; }
    float Choose(out float2 destination) { destination = float2(1, 2); return 1.0f; }
    float Choose(inout uint lane) { lane += 1u; return 1.0f; }
}

float Control(in float parameter)
{
    float2 writable = float2(0, 0);
    return Guard::Choose(writable);
}

float BadCalls()
{
    const float2 fixedValue = float2(1, 2);
    const uint fixedLane = 1u;
    float3 wider = float3(1, 2, 3);
    float4 lanes = float4(1, 2, 3, 4);
    return Guard::Choose(float2(1, 2)) + Guard::Choose(fixedValue) +
           Guard::Choose(lanes.xx) + Guard::Choose(wider) +
           Guard::Choose(1u) + Guard::Choose(fixedLane);
}
