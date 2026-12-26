struct IncludedData
{
    float3 position;
    float2 texCoord;
};

struct DataContainer
{
    IncludedData inner;
    IncludedData entries[2];
    float marker;
};
