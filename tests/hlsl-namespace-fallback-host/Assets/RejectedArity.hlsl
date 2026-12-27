namespace A {
    namespace B {
        float ProbeShade(float rootValue) { return rootValue; }
    }
}

namespace WrongArity {
    namespace A {
        namespace B {
            float ProbeShade(float value, float bias) { return value + bias; }
        }
    }
    float Read() {
        float invalidRelative = A::B::ProbeShade(1.0f);
        float validAbsolute = ::A::B::ProbeShade(1.0f);
        return invalidRelative + validAbsolute;
    }
}
