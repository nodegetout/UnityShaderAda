const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslNumericIssues} = require('../out/hlslNumericDiagnostics');

const codes = new Set(['hlsl-assignment-shape', 'hlsl-arithmetic-shape', 'hlsl-condition-shape']);

function check(text, options = {}) {
    const segment = {uri: 'file:///Assets/ExpressionTypes.hlsl', text, offset: options.offset ?? 0,
        uncertain: options.uncertain};
    return hlslNumericIssues([segment], segment, [segment], new Set(options.macros))
        .filter(issue => codes.has(issue.code))
        .map(({code, start, end}) => ({code, start, end}))
        .sort((left, right) => left.start - right.start);
}

function at(text, line, token, code, offset = 0) {
    const lineStart = text.indexOf(line);
    const tokenStart = line.indexOf(token);
    assert.ok(lineStart >= 0 && tokenStart >= 0, line);
    const start = offset + lineStart + tokenStart;
    return {code, start, end: start + token.length};
}

test('reports incompatible initializer and assignment RHS spans on UTF-16 CRLF source', () => {
    const text = [
        '// 🎨 preceding UTF-16 chars',
        'void Test(float2 pair, float4 wide, float scalar) {',
        '    float4 initialized = pair;',
        '    wide = pair;',
        '    float2 truncated = wide;',
        '    truncated = wide;',
        '    float4 broadcast = scalar;',
        '    wide = scalar;',
        '}'
    ].join('\r\n');
    const offset = 43;
    assert.deepEqual(check(text, {offset}), [
        at(text, 'float4 initialized = pair;', 'pair', 'hlsl-assignment-shape', offset),
        at(text, 'wide = pair;', 'pair', 'hlsl-assignment-shape', offset)
    ]);
});

test('reports opposite matrix orientation on the operator while accepting legal truncation and broadcast', () => {
    const text = [
        'void Test(float2 pair, float3 triple, float scalar, float2x3 rows, float3x2 columns, float3x3 large) {',
        '    float2 vectorTruncation = pair + triple;',
        '    float2 vectorBroadcast = pair + scalar;',
        '    float2x3 matrixTruncation = rows + large;',
        '    float2x3 matrixBroadcast = rows + scalar;',
        '    float2x3 invalid = rows + columns;',
        '}'
    ].join('\n');
    assert.deepEqual(check(text), [
        at(text, 'rows + columns', '+', 'hlsl-arithmetic-shape')
    ]);
});

test('distinguishes if and while conditions from legal vector and matrix ternaries', () => {
    const text = [
        'void Test(bool scalar, bool2 vectorMask, bool2x2 matrixMask) {',
        '    if (vectorMask) { }',
        '    while (matrixMask) { break; }',
        '    if (scalar) { }',
        '    while (vectorMask.x) { break; }',
        '    float2 vectorBranch = vectorMask ? float2(1, 2) : float2(3, 4);',
        '    float2x2 matrixBranch = matrixMask ? float2x2(1, 2, 3, 4) : float2x2(5, 6, 7, 8);',
        '}'
    ].join('\r\n');
    assert.deepEqual(check(text), [
        at(text, 'if (vectorMask)', 'vectorMask', 'hlsl-condition-shape'),
        at(text, 'while (matrixMask)', 'matrixMask', 'hlsl-condition-shape')
    ]);
});

test('uses lexical shadowing and withholds claims for macros or unknown conditional expressions', () => {
    const text = [
        'void Test(float2 value, float4 wide) {',
        '    if (value) { }',
        '    {',
        '        float value = 1;',
        '        if (value > 0) { }',
        '        wide = value;',
        '    }',
        '}'
    ].join('\n');
    assert.deepEqual(check(text), [
        at(text, 'if (value)', 'value', 'hlsl-condition-shape')
    ]);
    const conditional = [
        'void Test(float2 value, float4 wide) {',
        '#if FEATURE',
        '    if (value) { }',
        '    wide = value;',
        '#endif',
        '}'
    ].join('\n');
    assert.deepEqual(check(conditional), []);
    assert.deepEqual(check('void Test(float2 pair, float4 wide) { wide = pair; if (pair) { } }',
        {macros: ['pair']}), []);
});
