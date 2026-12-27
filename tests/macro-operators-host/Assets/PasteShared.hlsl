#include "PasteMacros.hlsl"

#if JOIN(2, PASS_SUFFIX) == 21
float PassNumber() { return 21.0; } // PASS_HIGH
#else
float PassNumber() { return 20.0; } // PASS_LOW
#endif

float ReadPassNumber() { return PassNumber(); }
