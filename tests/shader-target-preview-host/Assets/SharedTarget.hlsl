#ifndef ADA_SHARED_TARGET_PREVIEW_INCLUDED
#define ADA_SHARED_TARGET_PREVIEW_INCLUDED

#if SHADER_TARGET == 30
float SharedModel() { return 30.0; }
#elif SHADER_TARGET == 35
float SharedModel() { return 35.0; }
#elif SHADER_TARGET == 45
float SharedModel() { return 45.0; }
#elif SHADER_TARGET == 50
float SharedModel() { return 50.0; }
#else
float SharedModel() { return 0.0; }
#endif

float QueryShared() { return SharedModel(); }
#endif
