#ifndef ADA_VARIANT_SECONDARY_INCLUDED
#define ADA_VARIANT_SECONDARY_INCLUDED

namespace Scope {
    float Shade(float secondaryValue) { return secondaryValue + 28; } // SECONDARY_SCALAR
    float Shade(float2 secondaryVector) { return secondaryVector.y + 29; } // SECONDARY_VECTOR
}

#endif
