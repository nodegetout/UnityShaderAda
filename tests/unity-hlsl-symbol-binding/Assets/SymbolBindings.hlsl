#ifndef ADA_SYMBOL_BINDINGS_INCLUDED
#define ADA_SYMBOL_BINDINGS_INCLUDED

static const float BindingValue = 7;
struct BindingPayload { float value; };
typedef BindingPayload BindingAlias;
#define BINDING_OFFSET 3
#define BINDING_SCALE(value) ((value) * 2)

// BindingValue, BindingPayload and BINDING_SCALE are shared declarations.
float ReadShadow() {
    float BindingValue = 1;
    return BindingValue;
}

float ReadBinding(float inputValue) {
    BindingAlias payload;
    payload.value = BINDING_SCALE(inputValue);
    return BindingValue + BINDING_OFFSET + payload.value + ReadShadow();
}

#endif
