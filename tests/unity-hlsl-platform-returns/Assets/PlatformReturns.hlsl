#ifndef ADA_PLATFORM_RETURNS_INCLUDED
#define ADA_PLATFORM_RETURNS_INCLUDED
#if defined(SHADER_API_METAL) && !defined(ADA_FORCE_PORTABLE)
#define ADA_WIDE 1
#else
#define ADA_WIDE 0
#endif
#define ADA_JOIN(a, b) a ## b
#define ADA_USE_WIDE ADA_JOIN(ADA_, WIDE)

namespace Platform
{
#if ADA_USE_WIDE
    typedef float2 Shape;
    Shape Make(float value) { return float2(value, value); }
#else
    typedef float Shape;
    Shape Make(float value) { return value; }
#endif

    struct ScalarResult { float weight; };
    struct VectorResult { float2 bands; };

    ScalarResult Pick(float scalarValue)
    {
        ScalarResult result;
        result.weight = scalarValue + 10.0f;
        return result;
    }

    VectorResult Pick(float2 vectorValue)
    {
        VectorResult result;
        result.bands = vectorValue + 20.0f;
        return result;
    }
}

float ProbePlatformReturn()
{
#if ADA_USE_WIDE
    return Platform::Pick(Platform::Make(2.0f)).bands.y;
#else
    return Platform::Pick(Platform::Make(2.0f)).weight;
#endif
}
#endif
