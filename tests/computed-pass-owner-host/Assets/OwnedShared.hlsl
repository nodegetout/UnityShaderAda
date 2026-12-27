#ifndef ADA_COMPUTED_OWNED_SHARED
#define ADA_COMPUTED_OWNED_SHARED

#if defined(OWNER_CONDITIONAL)
float OwnerValue() { return 1.0; } // CONDITIONAL_OWNER
#elif defined(OWNER_STRINGIFIED)
float OwnerValue() { return 2.0; } // STRINGIFIED_OWNER
#elif defined(OWNER_LITERAL)
float OwnerValue() { return 3.0; } // LITERAL_OWNER
#else
float OwnerValue() { return 0.0; } // STANDALONE
#endif

float ReadOwner() { return OwnerValue(); }
#endif
