#ifndef ADA_NAMESPACE_BINDINGS_INCLUDED
#define ADA_NAMESPACE_BINDINGS_INCLUDED

namespace First {
    static const float Shade = 7;
    struct Payload { float firstValue; };
    namespace Nested {
        struct Payload { float nestedValue; };
    }
}

namespace Second {
    static const float Shade = 19;
    static const float ShadeOther = 31;
    struct Payload { float secondValue; };
}

namespace First {
    float LocalShadow() {
        float Shade = 3;
        return Shade;
    }
    float NamespaceShade() { return Shade; }
}

#endif
