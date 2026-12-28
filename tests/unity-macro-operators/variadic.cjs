const named = '#define SUM(a, b) ((a) + (b))\n#define ADD(a, ...) ((a) + SUM(__VA_ARGS__))';
const forwarded = named + '\n#define WRAP(...) ADD(__VA_ARGS__)';
const empty = '#define IGNORE(first, ...) first';
const stringify = '#define TEXT(...) #__VA_ARGS__';
const paste = '#define PREFIX(...) value_ ## __VA_ARGS__\n#define value_red 23';

function condition(definitions, expression) {
    return definitions + '\n#if ' + expression + '\n#define RESULT 1\n#endif';
}

exports.cases = {
    Control: '#define RESULT 1',
    HlslProgramControl: '#define RESULT 1',
    NestedConditional: condition(
        '#define CHECK(value) (value ? (0 ? CONDITIONAL_UNKNOWN : 9) : CONDITIONAL_UNKNOWN)',
        'CHECK(1) == 9'),
    FloatTokenPaste: '#define CAT(left, right) left ## right\n#define ADA_EXPRESSION_RESULT CAT(1., 5f)',
    NamedTail: condition(named, 'ADD(2, 3, 4) == 9'),
    HlslProgramNamedTail: condition(named, 'ADD(2, 3, 4) == 9'),
    OnlyTail: condition('#define CHECK(...) (__VA_ARGS__)', 'CHECK(6) == 6'),
    NestedForwarding: condition(forwarded, 'WRAP(2, (3 + 1), SUM(4, 5)) == 15'),
    ExpandCommaThenForward: condition(forwarded + '\n#define PAIR 3, 4', 'WRAP(2, PAIR) == 9'),
    OmittedTail: condition(empty, 'IGNORE(7) == 7'),
    ExplicitEmptyTail: condition(empty, 'IGNORE(7,) == 7'),
    EmptyOnlyTail: condition('#define TEST(...) (7 __VA_ARGS__)', 'TEST() == 7'),
    EmptyForwardedTail: condition('#define TEST(...) (7 __VA_ARGS__)\n#define FORWARD(...) TEST(__VA_ARGS__)', 'FORWARD() == 7'),
    StringifiedTail: stringify + '\n#include TEXT(Relative.hlsl)',
    StringifiedComma: stringify + '\n#include TEXT(Variadic,Header.hlsl)',
    RawPastedTail: condition(paste + '\n#define red blue', 'PREFIX(red) == 23'),
    MultiTokenPastedTail: condition(
        '#define PREFIX(...) 1 ## __VA_ARGS__\n#define ADD(a,b) ((a) + (b))\n#define WRAP(...) ADD(__VA_ARGS__)',
        'WRAP(PREFIX(2,3)) == 15'),
    EmptyPastedTail: condition('#define PREFIX(...) 21 ## __VA_ARGS__', 'PREFIX() == 21'),
    VaOpt: condition('#define TEST(first, ...) (first __VA_OPT__(+ __VA_ARGS__))', 'TEST(7) == 7 && TEST(7, 2) == 9'),
    GnuNamed: condition('#define TEST(values...) (values)', 'TEST(7) == 7'),
    GnuCommaOmitted: condition('#define ONE(a) a\n#define TEST(first, ...) ONE(first, ## __VA_ARGS__)', 'TEST(7) == 7'),
    GnuCommaNonempty: condition('#define SUM(a,b) ((a) + (b))\n#define TEST(first, ...) SUM(first, ## __VA_ARGS__)', 'TEST(7, 2) == 9'),
};

exports.diagnostics = {
    GnuNamed: "Expected ',' between macro parameter names.",
    NestedConditional: "Invalid conditional expression: unexpected '?'.",
};

exports.computeCases = {
    ComputeNamedTail: named + '\n#define VALUE ADD(2, 3, 4)',
    ComputeOnlyTail: '#define TEST(...) (__VA_ARGS__)\n#define VALUE TEST(9)',
};

exports.computeSource = (definitions) => `#pragma kernel Run
${definitions}
RWStructuredBuffer<uint> Output;
[numthreads(1, 1, 1)]
void Run(uint3 threadID : SV_DispatchThreadID) { Output[threadID.x] = VALUE; }
`;
