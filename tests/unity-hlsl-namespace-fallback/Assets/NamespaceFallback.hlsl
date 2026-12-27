#ifndef ADA_NAMESPACE_FALLBACK_INCLUDED
#define ADA_NAMESPACE_FALLBACK_INCLUDED

namespace A {
    namespace B {
        float Shade(float rootValue) { return rootValue + 16; } // ROOT_DECL
    }
}

namespace MissingNested {
    namespace A { float Other(float otherValue) { return otherValue; } }
    float Read() {
        float result = A::B::Shade(1.0f); // MISSING_NESTED
        return result;
    }
}

namespace MissingMember {
    namespace A { namespace B { float Other(float otherValue) { return otherValue; } } }
    float Read() {
        float result = A::B::Shade(1.0f); // MISSING_MEMBER
        return result;
    }
}

namespace LocalMatch {
    namespace A {
        namespace B {
            float Shade(float localValue) { return localValue + 28; } // LOCAL_DECL
        }
    }
    float Read() {
        float result = A::B::Shade(1.0f); // LOCAL_CALL
        return result;
    }
    float ReadRoot() {
        float result = ::A::B::Shade(1.0f); // ROOT_CALL
        return result;
    }
}

#endif
