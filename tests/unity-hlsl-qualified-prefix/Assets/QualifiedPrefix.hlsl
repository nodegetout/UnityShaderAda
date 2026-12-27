#ifndef ADA_QUALIFIED_PREFIX_INCLUDED
#define ADA_QUALIFIED_PREFIX_INCLUDED

namespace First {
    float Mix(float2 vectorTone, float strength) { return 16.0f + vectorTone.y * strength; }
    float Mix(float scalarTone, float strength) { return 28.0f + 2.0f * scalarTone * strength; }
}

namespace Second {
    float Mix(float2 otherTone, float strength) { return 42.0f + otherTone.y * strength; }
}

#endif
