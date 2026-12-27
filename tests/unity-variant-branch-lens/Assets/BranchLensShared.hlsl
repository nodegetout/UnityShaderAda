#ifndef ADA_BRANCH_LENS_SHARED_INCLUDED
#define ADA_BRANCH_LENS_SHARED_INCLUDED

#if defined(FEATURE_ON)
float3 SharedTint() { return float3(0, 1, 0); } // SHARED_ON
#else
float3 SharedTint() { return float3(0, 0, 0); } // SHARED_OFF
#endif

#endif
