namespace Guard
{
    typedef vector<float, 2> ToneAlias;
    float Duplicate(ToneAlias tone) { return tone.x; }
    float Duplicate(float2 tone) { return tone.y; }
    float Crossed(in float a, out uint b) { b = 7; return a; }
    float Crossed(out uint a, in float b) { a = 11; return b; }
    void Write(out float value) { value = 17.75; }
    void Wide(inout float2 value) { value += float2(17, 29); }
}

float ReadGuards()
{
    uint writable = 0u;
    Guard::Write(writable);
    const uint fixedValue = 0u;
    Guard::Write(fixedValue);
    Guard::Write(1u);
    uint4 wrongShape = uint4(0, 0, 0, 0);
    Guard::Wide(wrongShape);
    float a = 1.0f;
    float b = 2.0f;
    return Guard::Duplicate(float2(1, 2)) + Guard::Crossed(a, b);
}
