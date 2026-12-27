#ifndef ADA_ALIAS_WRITEBACK_INCLUDED
#define ADA_ALIAS_WRITEBACK_INCLUDED

namespace Types {
    typedef vector<float, 2> VectorBase;
    typedef VectorBase ToneAlias;
}

namespace Links {
    typedef Types::ToneAlias CrossAlias;
}

namespace Scope {
    float Shade(Links::CrossAlias vectorTone) { return vectorTone.y + 15; }
    float Shade(float scalarTone) { return scalarTone + 28; }

    float Write(out uint value) { value = 17; return 17; }
    float Write(in float value) { return value + 29; }

    float Update(inout uint value) { value += 29; return 29; }
    float Update(inout float value) { value += 17; return 17; }
}

#endif
