struct IncludedData
{
    float3 position;
    float2 texCoord;
};

struct DataContainer
{
    IncludedData inner;
    float marker;
};
