#ifndef ADA_VARIANT_DIAGNOSTICS_INCLUDED
#define ADA_VARIANT_DIAGNOSTICS_INCLUDED

float2 InspectDiagnostics()
{
    float firstOnly = 0.5;
    float invariantUnused = 1.0;
    float chosen = 0.25;
#if defined(DIAG_ALT)
    chosen = 0.75;
#endif
#if defined(DIAG_FIRST)
    float firstChannel = firstOnly >= 0.5 ? 1.0 : 0.0;
#else
    float firstChannel = 0.0;
#endif
    return float2(firstChannel, chosen);
}

#endif
