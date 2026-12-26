const assert = require('node:assert/strict');
const test = require('node:test');
const { hlslIntrinsicCalls } = require('../out/hlslIntrinsicCalls');

const catalog = new Map([['atan', [1, 2]], ['sin', [1]], ['clamp', [3]]]);
const calls = source => {
    const result = hlslIntrinsicCalls(source, name => catalog.get(name));
    for (const call of result) {
        assert.equal(source.slice(call.start, call.end), call.name);
        assert.deepEqual(call.acceptedArities, catalog.get(call.name));
    }
    return result.map(({name, argumentCount}) => [name, argumentCount]);
};

test('counts direct and nested calls with UTF-16 identifier offsets', () => {
    const source = '/* 🎨 */ return clamp(atan(uv.x, uv.y), vector<float,4>(0), values[other(1, 2)]); sin()';
    assert.deepEqual(calls(source), [['clamp', 3], ['atan', 2], ['sin', 0]]);
    assert.equal(hlslIntrinsicCalls(source, name => catalog.get(name))[0].start, source.indexOf('clamp'));
    assert.deepEqual(calls('sin(a < b); atan(a < b, c > d); sin(factory<float, 4>(x)); sin(atan(x));'),
        [['sin', 1], ['atan', 2], ['sin', 1], ['sin', 1], ['atan', 1]]);
    assert.deepEqual(calls('value > sin(1.); atan(a < b, c > (d));'), [['sin', 1], ['atan', 2]]);
    assert.deepEqual(hlslIntrinsicCalls('sin(x)', () => undefined), []);
});

test('ignores comments, string contents, directives and continued macro bodies', () => {
    const source = [
        '#define EXPRESSION sin(1, 2) \\',
        '  clamp(0) \\',
        '  atan(3)',
        '/* sin(0) */ // atan(0)',
        'debug("sin(0), clamp(4)"); sin("escaped \\" (");',
        'debug("an unfinished string with sin(1,2)',
        'return atan(/* 🎨 */ value);',
    ].join('\r\n');
    assert.deepEqual(calls(source), [['sin', 1], ['atan', 1]]);
});

test('excludes methods, qualified calls, declarations and incomplete expressions', () => {
    const source = [
        '[inline] half sin(float v) : SV_Target { return atan(v); }',
        'float clamp(float x, float y, float z);',
        'vector<float, 4> sin(float x);',
        'float f(float x) { if (x) return sin(x); else atan(x); }',
        'obj.sin(x); ptr->sin(x); lib::sin(x); ::sin(x); obj.method(sin(x));',
        'sin(value,); atan(,value); clamp(a,,b); sin(a +); sin(foo(2,));',
        'sin((a]); clamp(a, b; sin(c);',
        'clamp(a, sin(b),',
    ].join('\n');
    assert.deepEqual(calls(source), [
        ['atan', 1], ['sin', 1], ['atan', 1], ['sin', 1], ['sin', 1], ['sin', 1],
    ]);
});

test('does not report calls spanning an unresolved preprocessor directive', () => {
    assert.deepEqual(calls('atan(a,\n#if FLAG\n b\n#else\n c\n#endif\n);\nsin(d);'), [['sin', 1]]);
});
