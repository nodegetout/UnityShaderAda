const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslUnusedLocals} = require('../out/hlslUnusedLocals');

function unused(text, offset = 0, macros = []) {
    return hlslUnusedLocals({text, offset}, new Set(macros));
}

test('reports exact UTF-16 declaration and safe isolated line spans across CRLF', () => {
    const text = [
        '// 彩色 🎨 before the code',
        'float Run(float parameter) {',
        '    float uninitialized;',
        '    const float initialized = - 1.0f;',
        '    float used = parameter;',
        '    return used;',
        '}',
        '',
    ].join('\r\n');
    const offset = 42;
    const expected = ['uninitialized', 'initialized'].map(name => {
        const localStart = text.indexOf(name === 'initialized' ? 'initialized =' : name);
        const lineStart = text.lastIndexOf('\n', localStart) + 1;
        const lineEnd = text.indexOf('\n', localStart) + 1;
        return {name, start: offset + localStart, end: offset + localStart + name.length, assigned:false,
            removal:{start:offset + lineStart, end:offset + lineEnd}};
    });
    const issues = unused(text, offset);
    assert.deepEqual(issues, expected);
    let edited = text;
    for (const {removal} of [...issues].reverse()) {
        edited = edited.slice(0, removal.start - offset) + edited.slice(removal.end - offset);
    }
    assert.equal(edited, [
        '// 彩色 🎨 before the code', 'float Run(float parameter) {',
        '    float used = parameter;', '    return used;', '}', '',
    ].join('\r\n'));
});

test('distinguishes simple writes from equality, compound updates, increments, and call arguments', () => {
    const text = [
        'void MayWrite(out float target) { target = 1; }',
        'float Run() {',
        '    float onlyWritten;',
        '    onlyWritten = SideEffect();',
        '    float equality = 0;',
        '    float compound = 1;',
        '    float increment = 2;',
        '    float post = 2;',
        '    float mayWrite;',
        '    float unknown = 1;',
        '    float selfRead = 2;',
        '    compound += 2;',
        '    ++increment;',
        '    post++;',
        '    MayWrite(mayWrite);',
        '    Arbitrary(unknown);',
        '    selfRead = selfRead + 1;',
        '    return float(equality == 2);',
        '}',
    ].join('\n');
    const start = text.indexOf('onlyWritten');
    assert.deepEqual(unused(text), [{name:'onlyWritten', start, end:start + 'onlyWritten'.length, assigned:true}]);
});

test('tracks lexical shadowing, loop bindings, declarators, array indexes and method fields', () => {
    const text = [
        'struct Surface {',
        '    float tone;',
        '    float Method(float parameter) {',
        '        float tone = parameter;',
        '        float abandoned;',
        '        return this.tone;',
        '    }',
        '};',
        'float Run() {',
        '    float shadow = 1;',
        '    { float shadow = 2; Consume(shadow); }',
        '    float mixed = 1, read = 2;',
        '    float values[4];',
        '    float lonelyArray[4];',
        '    int index = 2;',
        '    values[index] = read;',
        '    float loopOnly = 2;',
        '    for (int loopOnly = 0; loopOnly < 2; ++loopOnly) { Consume(loopOnly); }',
        '    return 0;',
        '}',
    ].join('\n');
    const issues = unused(text);
    assert.deepEqual(issues.map(issue => issue.name), ['tone', 'abandoned', 'shadow', 'mixed', 'lonelyArray', 'loopOnly']);
    const [methodTone, , shadow, mixed, array, loop] = issues;
    assert.equal(methodTone.start, text.indexOf('tone = parameter'));
    assert.equal(shadow.start, text.indexOf('shadow = 1'));
    assert.equal(loop.start, text.indexOf('loopOnly = 2'));
    for (const item of [methodTone, mixed, array]) assert.equal(item.removal, undefined);
});

test('skips macro-injected, conditional and unsupported regions without identifier exemptions', () => {
    const text = [
        '#define INJECT() Consume(hidden)',
        'float Macro() { float hidden; INJECT(); return 0; }',
        'float ExternalMacro() { float hidden; EXTERNAL(); return 0; }',
        'float Conditional() {',
        '    float conditional;',
        '#if VARIANT',
        '    Consume(conditional);',
        '#endif',
        '    return 0;',
        '}',
        'float Unsupported() { float unknown; switch (0) { default: return 0; } }',
        'float Intentional() { float _; float __; float unused; float unusedValue; float _unused_2; return 0; }',
        'float Known() { float reports; return 0; }',
    ].join('\n');
    assert.deepEqual(unused(text, 0, ['EXTERNAL']).map(issue => issue.name),
        ['_', '__', 'unused', 'unusedValue', '_unused_2', 'reports']);
    assert.deepEqual(unused('float Run() { float keep; return 0; }\n#endif'), []);
    assert.deepEqual(unused('float Run() { float keep \\\r\n = 1; return 0; }'), []);
    const continuedComment = [
        'float Run() {', '    float visible = 1;', '    {',
        '        // continuation \\', '        float visible = 2;', '        return visible;', '    }', '}',
    ].join('\n');
    assert.deepEqual(unused(continuedComment), []);
});

test('only removes isolated straightforward declarations, leaving comments and complex initializers intact', () => {
    const text = [
        'float Run() {',
        '    // keep leading documentation',
        '    const int safe = 0x10u;',
        '    float trailingComment = 2; // keep trailing comment',
        '    float embeddedComment /* keep */ = 2;',
        '    float sideEffect = Sample();',
        '    float arithmetic = 1.0 + 2.0;',
        '    float vectorValue = float3(1, 2, 3).x;',
        '    int grouped, other;',
        '    float sameLine; UseSomething();',
        '    return 0;',
        '}',
    ].join('\n');
    const issues = unused(text);
    assert.deepEqual(issues.map(issue => issue.name), ['safe', 'trailingComment', 'embeddedComment', 'sideEffect',
        'arithmetic', 'vectorValue', 'grouped', 'other', 'sameLine']);
    assert.deepEqual(issues.filter(issue => issue.removal).map(issue => issue.name), ['safe']);
    const {start, end} = issues[0].removal;
    assert.equal(text.slice(start, end), '    const int safe = 0x10u;\n');
    assert.equal(text.slice(0, start) + text.slice(end), text.replace('    const int safe = 0x10u;\n', ''));
});

test('preserves constants used as array extents, attributes and generic dimensions', () => {
    const text = [
        'void Run() {',
        '    const int arrayCount = 2;',
        '    const int unrollCount = 2;',
        '    const int components = 2;',
        '    const int rows = 2;',
        '    const int columns = 3;',
        '    float values[arrayCount];',
        '    vector<float, components> sized;',
        '    matrix<float, rows, columns> transform;',
        '    [unroll(unrollCount)] for (int i = 0; i < 2; i++) Consume(i);',
        '    Use(values, sized, transform);',
        '}',
    ].join('\n');
    assert.deepEqual(unused(text), []);
});
