const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslNumericIssues} = require('../out/hlslNumericDiagnostics');

const uri = 'file:///Assets/Swizzles.hlsl';

function run(text, {offset = 0, macros, uncertain, includes = []} = {}) {
    const source = {uri, text, offset, uncertain};
    return hlslNumericIssues([source], source, [source, ...includes], new Set(macros))
        .filter(issue => issue.code === 'hlsl-invalid-swizzle');
}

function names(text, options) {
    const offset = options?.offset ?? 0;
    return run(text, options).map(issue => text.slice(issue.start - offset, issue.end - offset));
}

test('returns exact UTF-16 vector selector ranges and rejects mixed, out-of-range and long accesses', () => {
    const offset = 53;
    const text = [
        '// 🎨 UTF-16 before the first swizzle',
        'float Run(float2 value) {',
        '    Use(value.xr);',
        '    Use(value.z);',
        '    Use(value.xyxyx);',
        '    Use(value.xyzzy);',
        '    Use(value.notASelector);',
        '    Use(value.xy);',
        '    Use(value.rg);',
        '    return value.x;',
        '}',
    ].join('\r\n');
    const expected = [
        ['xr', 'Use one component naming convention throughout.'],
        ['z', 'A component is outside this 2-component vector.'],
        ['xyxyx', 'Select at most four components.'],
        ['xyzzy', 'Select at most four components.'],
        ['notASelector', 'Use xyzw or rgba to select components.'],
    ].map(([selector, reason]) => {
        const start = offset + text.indexOf('value.' + selector) + 'value.'.length;
        return {start, end:start + selector.length, code:'hlsl-invalid-swizzle',
            message:`Invalid swizzle '.${selector}'. ${reason}`};
    });
    assert.deepEqual(run(text, {offset}), expected);
});

test('checks matrix coordinate conventions, dimensions and four-lane limit', () => {
    const text = [
        'void Run(float2x3 matrixValue) {',
        '    Use(matrixValue._m00_m12);',
        '    Use(matrixValue._11_23);',
        '    Use(matrixValue._m00_m00);',
        '    Use(matrixValue._m00_12);',
        '    Use(matrixValue._m20);',
        '    Use(matrixValue._24);',
        '    Use(matrixValue._00);',
        '    Use(matrixValue._m00_m01_m02_m10_m11);',
        '    Use(matrixValue.xy);',
        '}',
    ].join('\n');
    assert.deepEqual(names(text), ['_m00_12', '_m20', '_24', '_00', '_m00_m01_m02_m10_m11', 'xy']);
});

test('allows repeated reads and diagnoses direct writes and compound writes to duplicate components', () => {
    const text = [
        'void Run(float4 value, float2x2 matrixValue) {',
        '    Use(value.xx);',
        '    Use(value.rr == value.rr);',
        '    value.xx = float2(1, 2);',
        '    value.rr += 1;',
        '    value.yy++;',
        '    ++value.zz;',
        '    (value.ww) = float2(1, 2);',
        '    value.xx.xy = 1;',
        '    value.xx.x = 1;',
        '    value.rr[0] = 1;',
        '    Use(value.xx.xy);',
        '    Use(value.rr[0]);',
        '    Use(value.xy[value.xx.x]);',
        '    value.xy *= 2;',
        '    matrixValue._m00_m00 = float2(1, 2);',
        '    matrixValue._11_22 += 1;',
        '}',
    ].join('\n');
    const result = run(text);
    assert.deepEqual(names(text), ['xx', 'rr', 'yy', 'zz', 'ww', 'xx', 'xx', 'rr', '_m00_m00']);
    assert.ok(result.every(issue => issue.message.includes('A swizzle with repeated components cannot be used as a write target.')));
    assert.equal(result[0].start, text.indexOf('value.xx =') + 'value.'.length);
});

test('uses array elements, struct fields and definite function results without guessing unknown values', () => {
    const text = [
        'float2 Make();',
        'float2 Ambiguous(int value);',
        'float4 Ambiguous(float value);',
        'void Run(Payload info, float2 values[2][2]) {',
        '    Use(info.xx);',
        '    Use(info.coordinates.y);',
        '    Use(info.coordinates.w);',
        '    Use(info.positions[0].z);',
        '    Use(values[0][0].w);',
        '    Use(values[0][0].xy);',
        '    Use(values[0].w);',
        '    Use(Make().w);',
        '    Use(Unknown().w);',
        '    Use(Ambiguous(0).w);',
        '}',
    ].join('\n');
    const includes = [{uri:'file:///Assets/Payload.hlsl', offset:5,
        text:'struct Payload { float xx; float2 coordinates; float2 positions[2]; };'}];
    assert.deepEqual(names(text, {includes}), ['w', 'z', 'w', 'w']);
});

test('checks parenthesized and cast shapes while leaving unknown and literal expressions alone', () => {
    const text = [
        'void Run(float2 first, float4 bigger) {',
        '    Use((first).xy);',
        '    Use((first).z);',
        '    Use((float2)bigger.xy);',
        '    Use((float4)first.x);',
        '    Use(((float2)bigger).z);',
        '    Use(Unknown(first).z);',
        '    Use((Unknown(first)).z);',
        '    Use((first + bigger).w);',
        '    Use(1.0f);',
        '    Use(1.f);',
        '}',
    ].join('\n');
    assert.deepEqual(names(text), ['z', 'z', 'w']);
});

test('suppresses diagnostics at macro and uncertain scopes without masking definite sites', () => {
    const text = [
        '#define IGNORE(x) 0',
        'void Run(float2 vectorValue) {',
        '    Use(IGNORE(vectorValue.z));',
        '    Use(vectorValue.z);',
        '    Use(vectorValue.w);',
        '    Use(vectorValue.y);',
        '}',
    ].join('\n');
    const uncertain = text.lastIndexOf('vectorValue.z');
    assert.deepEqual(names(text, {uncertain:[{start:uncertain, end:uncertain + 'vectorValue.z'.length}]}), ['w']);
    assert.deepEqual(names(text, {macros:['float2']}), []);
    assert.deepEqual(names(text, {macros:['vectorValue']}), []);
    assert.deepEqual(names(text, {macros:['z']}), ['w']);
});

test('uses owner fields and method parameters and locals before same-named globals', () => {
    const text = [
        'float2 coords;',
        'float4 wider;',
        'struct Surface {',
        '    float4 coords;',
        '    float2 wider;',
        '    float Field() { return coords.w; }',
        '    float Parameter(float4 wider) { return wider.w; }',
        '    float Local() { float4 wider; return wider.w; }',
        '    float InvalidField() { return wider.w; }',
        '    float InvalidParameter(float2 coords) { return coords.w; }',
        '    float InvalidLocal() { float2 coords; return coords.w; }',
        '    float Explicit() { return this.wider.w; }',
        '};',
    ].join('\n');
    assert.deepEqual(names(text), ['w', 'w', 'w', 'w']);
    assert.deepEqual(run(text).map(issue => issue.start), [
        'float InvalidField() { return wider.w',
        'float InvalidParameter(float2 coords) { return coords.w',
        'float InvalidLocal() { float2 coords; return coords.w',
        'float Explicit() { return this.wider.w',
    ].map(line => text.indexOf(line) + line.length - 1));
});
