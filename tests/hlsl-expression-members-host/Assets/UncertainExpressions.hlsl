float RuntimeControls(float2 known)
{
    float indexControl = known[RuntimeIndex()];
    float mathControl = (known + ExternalVector()).x;
    float unknownMember = ExternalPayload()[2].tone;
    return indexControl + mathControl + unknownMember;
}
