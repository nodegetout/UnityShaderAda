#ifndef ADA_VARIANT_PRIMARY_INCLUDED
#define ADA_VARIANT_PRIMARY_INCLUDED

namespace Scope {
    float Shade(float primaryValue) { return primaryValue + 16; } // PRIMARY_SCALAR
    float Shade(float2 primaryVector) { return primaryVector.y + 17; } // PRIMARY_VECTOR
}

#endif
