#include "MacroMath.hlsl"
#define TEST ALIAS

#if TEST(ADD(PASS_VALUE, ZERO()), 1)
float PassValue() { return 2.0; } // PASS_HIGH
#else
float PassValue() { return 0.0; } // PASS_LOW
#endif

float ReadPassValue() { return PassValue(); }
