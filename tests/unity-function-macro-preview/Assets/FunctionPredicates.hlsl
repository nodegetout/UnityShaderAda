#ifndef ADA_FUNCTION_PREDICATES_INCLUDED
#define ADA_FUNCTION_PREDICATES_INCLUDED

#define AT_LEAST(value, limit) ((value) >= (limit))
#define NESTED_CHECK(value) AT_LEAST((value) + 1, LIMIT())
#define CHECK_ALIAS NESTED_CHECK
#define LIMIT() 4

#if AT_LEAST(2, 2) && !AT_LEAST(2, 3)
#define DIRECT_RESULT 10
#else
#define DIRECT_RESULT 100
#endif

#if AT_LEAST
#define BARE_RESULT 100
#else
#define BARE_RESULT 1
#endif

#if CHECK_ALIAS(LEVEL)
#define PREDICATE_RESULT (DIRECT_RESULT + BARE_RESULT + 20)
#else
#define PREDICATE_RESULT (DIRECT_RESULT + BARE_RESULT)
#endif

#endif
