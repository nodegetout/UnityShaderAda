#ifndef ADA_NESTED_OVERLOADS_INCLUDED
#define ADA_NESTED_OVERLOADS_INCLUDED

struct NestedPayload
{
    float tone;
};

namespace Nested
{
    float Make(float scalarValue) { return scalarValue + 1.0f; }
    float3 Make(float3 vectorValue) { return vectorValue + float3(2.0f, 3.0f, 4.0f); }

    float3 Relay(float3 vectorValue) { return vectorValue * 2.0f; }

    NestedPayload Wrap(float scalarValue)
    {
        NestedPayload result;
        result.tone = scalarValue * 3.0f;
        return result;
    }

    float Select(float scalarValue) { return scalarValue + 10.0f; }
    float Select(float3 vectorValue) { return vectorValue.y + 20.0f; }
    float Select(NestedPayload payloadValue) { return payloadValue.tone + 40.0f; }

    float Cross(float left, uint right) { return left + right; }
    float3 Cross(uint left, float right) { return float3(left, right, 0.0f); }

    float Choose(float left, uint right) { return left + right; }
    float3 Choose(uint left, float right) { return float3(left, right, 0.0f); }
}

#endif
