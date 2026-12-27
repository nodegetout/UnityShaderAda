#ifndef ADA_QUALIFIED_OVERLOADS_INCLUDED
#define ADA_QUALIFIED_OVERLOADS_INCLUDED

namespace First {
    float Shade(float2 vectorTone) { return 15.0f + vectorTone.y; }
    float Shade(float scalarTone) { return 28.0f + scalarTone; }
    float Shade(uint laneTone) { return 42.0f + laneTone; }
    float ConvertTone(float2 tone) { return 51.0f + tone.y; }
    float ConvertTone(float3 tone) { return 69.0f + tone.z; }

    namespace Nested {
        float Shade(float scalarTone) { return 60.0f + scalarTone; }
    }
}

namespace Second {
    float Shade(float scalarTone) { return 70.0f + scalarTone; }
}

namespace First {
    float Default(float value, float bias = 0.25f) { return value + bias; }
    float ReadBack(float value) { return Shade(value); }
}

#endif
