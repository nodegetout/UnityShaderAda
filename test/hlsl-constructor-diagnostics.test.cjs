const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslNumericIssues} = require('../out/hlslNumericDiagnostics');

const main = 'file:///Assets/Constructors.hlsl';
const header = 'file:///Assets/Shapes.hlsl';

function check(text, options = {}) {
    const active = {uri: main, text, offset: options.offset ?? 0, uncertain: options.uncertain};
    return hlslNumericIssues([active], active, [active, ...(options.includes ?? [])], new Set(options.macros))
        .filter(issue => issue.code === 'hlsl-constructor-components')
        .map(({start, end, message}) => ({start, end, message}));
}

function viewed(text, issues, offset = 0) {
    return issues.map(issue => [text.slice(issue.start - offset, issue.end - offset), issue.message]);
}

test('reports zero, one and excess component spans in UTF-16 across CRLF', () => {
    const text = [
        '// 🎨 precedes each constructor',
        'void Run() {',
        '    float3 empty = float3();',
        '    float4 tooFew = float4(1.0h);',
        '    float2 tooMany = float2(1, 2, 3);',
        '    float2x2 matrixBad = float2x2(1, 2, 3);',
        '    vector<float, 3> generic = vector<float, 3>(1, 2);',
        '}',
    ].join('\r\n');
    const offset = 81;
    const result = check(text, {offset});
    const expected = [
        ['float3()', 'float3', 'float3', 3, 0],
        ['float4(1.0h)', 'float4', 'float4', 4, 1],
        ['float2(1, 2, 3)', 'float2', 'float2', 2, 3],
        ['float2x2(1, 2, 3)', 'float2x2', 'float2x2', 4, 3],
        ['vector<float, 3>(1, 2)', 'vector<float, 3>', 'vector<float,3>', 3, 2],
    ].map(([call, label, type, needed, received]) => {
        const start = offset + text.indexOf(call);
        return {start, end: start + label.length, message: `${type} needs ${needed} components but received ${received}.`};
    });
    assert.deepEqual(result, expected);
});

test('counts mixed nested vectors and matrices while treating casts separately', () => {
    const text = [
        'void Run() {',
        '    float4 color = float4((float3)1, (2.0));',
        '    float4 blend = float4((float2(1.0h, 2.0f)), float(3), 4u);',
        '    float2x2 explicitMatrix = float2x2(float2(1, 2), float2(3, 4));',
        '    float2x2 castMatrix = (float2x2)0;',
        '    vector<half, 3> genericVector = vector<half, 3>(0x1u, +2.0h, -3.0f);',
        '    matrix<float, 2, 3> genericMatrix = matrix<float, 2, 3>(float3(1, 2, 3), 4, 5, 6.0e0);',
        '    float4 flatten = float4((explicitMatrix));',
        '    float2 bad = float2((float3)1);',
        '}',
    ].join('\n');
    assert.deepEqual(viewed(text, check(text)), [['float2', 'float2 needs 2 components but received 3.']]);
});

test('resolves visible variables, ranks, indices and numeric fields without confusing struct names with swizzles', () => {
    const text = [
        'void Run(float2 color, float2x2 matrixValue, Bundle bundle) {',
        '    float2 array[2][2];',
        '    float4 fromFields = float4(color.yx, bundle.rows[0].x, matrixValue._m11);',
        '    float4 fromMatrixRows = float4(matrixValue[0], matrixValue[1]);',
        '    float3 twoRankIndexes = float3(array[0][1], bundle.xx);',
        '    float3 bad = float3(bundle.rows[0], array[0][1]);',
        '    float3 rowBad = float3(matrixValue[0]);',
        '    float2 unsliced = float2(array[0]);',
        '    float2 invalidSwizzle = float2(color.w);',
        '}',
    ].join('\n');
    const extra = [{uri: header, offset: 17,
        text:'struct Bundle { float3 rows[2]; float xx; };'}];
    assert.deepEqual(viewed(text, check(text, {includes:extra})), [
        ['float3', 'float3 needs 3 components but received 5.'],
        ['float3', 'float3 needs 3 components but received 2.'],
    ]);
});

test('does not reuse an invalid nested vector shape for its outer constructor', () => {
    const text = [
        'void Run() {',
        '    float4 bad = float4(float2(1), 2);',
        '    float4 castBad = float4((float)float2(1), 2);',
        '    float4 scalarWrapped = float4(float(float2(1)), 2);',
        '}',
    ].join('\n');
    assert.deepEqual(viewed(text, check(text)), [
        ['float2', 'float2 needs 2 components but received 1.'],
        ['float2', 'float2 needs 2 components but received 1.'],
        ['float2', 'float2 needs 2 components but received 1.'],
    ]);
});

test('leaves macro-discarded, macro-shadowed and conditionally uncertain constructors alone', () => {
    const text = [
        '#define IGNORE(expression) 0',
        '#define float3(x) myOtherConstructor(x)',
        'void Run() {',
        '    float4 hidden = IGNORE(float4(1));',
        '    float3 shadowed = float3(1);',
        '    float2 unknown = float2(1);',
        '    float2 actual = float2(2);',
        '}',
    ].join('\n');
    const uncertain = text.indexOf('float2(1)');
    assert.deepEqual(viewed(text, check(text, {uncertain:[{start:uncertain, end:uncertain + 9}]})),
        [['float2', 'float2 needs 2 components but received 1.']]);
    assert.deepEqual(check(text, {macros:['float2']}), []);
});

test('uses only definite returned types and infers complete constructor operands through operators', () => {
    const text = [
        'struct Bundle { float scalar; };',
        'float2 Make(float input);',
        'float3 Choose(float input);',
        'float2 Choose(int input);',
        'void Run(Bundle bundle, float3 value) {',
        '    float4 unknown = float4(Undeclared(), 1);',
        '    float4 ambiguous = float4(Choose(1.0), 1);',
        '    float4 known = float4(Make(1), 1);',
        '    float4 partial = float4(value + bundle.scalar, 1);',
        '    float4 castPrecedence = float4((float)value.x + bundle.scalar, 1);',
        '    float4 callIndexer = float4(value + Make(1)[0], 1);',
        '}',
    ].join('\n');
    assert.deepEqual(viewed(text, check(text)), [
        ['float4', 'float4 needs 4 components but received 3.'],
        ['float4', 'float4 needs 4 components but received 2.']
    ]);
});
