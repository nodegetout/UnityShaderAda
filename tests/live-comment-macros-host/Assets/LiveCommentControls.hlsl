//! ADA_CONTROL
//! @brief ADA_DOCUMENTATION_ONLY
#if defined(ADA_DOCUMENTATION_ONLY)
float DocumentationTokenIsMacro() { return 1; }
#else // NOT_DOCUMENTATION_MACRO
float DocumentationTokenIsMacro() { return 0; }
#endif

#if defined(SHADER_API_METAL)
float UnknownCompilerTarget() { return 1; }
#else // UNKNOWN_TARGET_ELSE
float UnknownCompilerTarget() { return 0; }
#endif
