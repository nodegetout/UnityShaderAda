#define CHANNEL_ALIAS shortVector

struct FieldNames
{
    float zw;
    float4 xrgba;
    float _m02;
};

float ReadRepeated(float2 value) { return value.x + value.y; }

float4 InspectSwizzles(float2 shortVector, float4 fullVector, float2x2 matrix, FieldNames named)
{
    float outside = shortVector.z;
    float2 mixed = fullVector.xr;
    float4 tooLong = fullVector.xyzwx;
    float absentCell = matrix._m02;
    float2 mixedMatrix = matrix._m00_11;
    fullVector.xx = float2(1.0, 0.0);
    fullVector.xx.xy = float2(0.0, 1.0);
    fullVector.xx.x = 0.0;
    (fullVector.xx) = float2(0.0, 1.0);
    matrix._m00_m00 = float2(0.0, 1.0);
    ++fullVector.xx;

    float2 repeatedRead = shortVector.xx;
    bool repeatedComparison = all(fullVector.xx == float2(0.0, 0.0));
    float repeatedArgument = ReadRepeated(fullVector.xx);
    float indexTargets[2];
    indexTargets[(int)fullVector.xx.x] = 1.0;
    float2 repeatedColor = fullVector.rr;
    float2 matchingMatrix = matrix._m00_m11;
    float2 matchingOneBased = matrix._11_22;
    float fieldNamedSwizzle = named.zw;
    float4 fieldNamedLongSwizzle = named.xrgba;
    float fieldNamedMatrix = named._m02;
    float fromMacro = CHANNEL_ALIAS.z;
    float unknown = unresolvedVector.z;
    return repeatedRead.xyxy + repeatedColor.xyxy;
}
