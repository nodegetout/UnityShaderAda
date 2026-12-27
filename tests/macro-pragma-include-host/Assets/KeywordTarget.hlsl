#pragma multi_compile_local _ HEADER_ON
#pragma target 4.5 HEADER_ON

#if defined(HEADER_ON)
float HeaderFlag() { return 1.0; } // FLAG_ON
#else
float HeaderFlag() { return 0.0; } // FLAG_OFF
#endif
