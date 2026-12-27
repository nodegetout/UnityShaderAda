namespace UnknownControls {
    float Choose(float2 value) { return value.x; }
    float Choose(float3 value) { return value.z; }
}

#define OPAQUE_ARGUMENTS MakeRuntimeTuple()

float ChooseFromMacro() { return UnknownControls::Choose(OPAQUE_ARGUMENTS); }
float ChooseFromUnknownType() { return UnknownControls::Choose(RuntimeValue()); }
