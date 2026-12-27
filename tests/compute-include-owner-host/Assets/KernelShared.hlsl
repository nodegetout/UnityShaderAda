#ifndef ADA_KERNEL_SHARED
#define ADA_KERNEL_SHARED
#if defined(OWNER_LITERAL)
uint OwnerValue() { return 1; } // LITERAL_KERNEL
#elif defined(OWNER_COMPUTED)
uint OwnerValue() { return 2; } // COMPUTED_KERNEL
#elif defined(OWNER_GRAPHICS)
uint OwnerValue() { return 3; } // GRAPHICS_PASS
#else
uint OwnerValue() { return 0; } // NO_OWNER
#endif
uint ReadOwner() { return OwnerValue(); }
#endif
