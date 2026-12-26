#ifndef ADA_FIELD_REFACTOR_SHARED
#define ADA_FIELD_REFACTOR_SHARED

struct PackedField
{
    float4 tint : TEXCOORD0; // tint remains in this comment.
    float4 secondaryTint : TEXCOORD1;
};

struct OtherField
{
    float4 tint : COLOR0;
};

struct FieldContainer
{
    PackedField entries[2];
};

float4 ReadPacked(PackedField input)
{
    return input.tint;
}

#endif
