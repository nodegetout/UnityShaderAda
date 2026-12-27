#ifndef ADA_PASTE_MACROS_INCLUDED
#define ADA_PASTE_MACROS_INCLUDED
#define RAW_JOIN(left, right) left ## right
#define JOIN(left, right) RAW_JOIN(left, right)
#define SLOT_1 1
#define SLOT_RAW_SUFFIX 2
#endif
