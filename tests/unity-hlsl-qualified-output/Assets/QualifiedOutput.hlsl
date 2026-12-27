#ifndef ADA_QUALIFIED_OUTPUT_INCLUDED
#define ADA_QUALIFIED_OUTPUT_INCLUDED

namespace First {
    float Choose(in float value) { return value + 10; }
    float Choose(out float2 outputValue) { outputValue = float2(17, 29); return 53; }
    float Choose(inout uint lane) { lane += 40; return 61; }
}

#endif
