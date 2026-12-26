const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslLocalDiagnostics} = require('../out/hlslUnusedLocals');

function diagnostics(text, offset = 0, macros = []) {
    return hlslLocalDiagnostics({text, offset}, new Set(macros));
}

function issues(text) {
    return diagnostics(text).assignments.map(({name, kind, start}) => [name, kind, start]);
}

test('reports exact UTF-16 assignment spans and removes only isolated literal actions', () => {
    const text = [
        '// 🎨 before the function',
        'float Run() {',
        '    // preserve documentation',
        '    float value  =  1.0;',
        '    value = 2.0;',
        '    value = SideEffect();',
        '    value = 3.0; // preserve comment',
        '    value /* name comment */ = 4.0;',
        '    value = 5.0;',
        '    return value;',
        '}',
        '',
    ].join('\r\n');
    const offset = 81;
    const actual = diagnostics(text, offset);
    assert.deepEqual(actual.locals, []);
    const deletedLine = '    value = 2.0;\r\n';
    const initial = text.indexOf('value  =');
    const second = text.indexOf(deletedLine);
    const expected = [
        {name:'value', start:offset + initial, end:offset + initial + 5, kind:'initializer',
            removal:{start:offset + initial + 5, end:offset + text.indexOf(';', initial)}},
        {name:'value', start:offset + second + 4, end:offset + second + 9, kind:'assignment',
            removal:{start:offset + second, end:offset + second + deletedLine.length}},
        ...['value = SideEffect', 'value = 3.0', 'value /*'].map(part => {
            const start = offset + text.indexOf(part);
            return {name:'value', start, end:start + 5, kind:'assignment'};
        }),
    ];
    assert.deepEqual(actual.assignments, expected);
    let edited = text;
    for (const {removal} of [...actual.assignments].reverse()) {
        if (removal) edited = edited.slice(0, removal.start - offset) + edited.slice(removal.end - offset);
    }
    assert.equal(edited, text.replace('value  =  1.0;', 'value;').replace(deletedLine, ''));
});

test('diagnoses a write only when every continuing branch makes its value dead', () => {
    const cases = [
        ['if (flag) value = 2; else value = 3;', true],
        ['if (flag) value = 2;', false],
        ['if (flag) { if (other) return 0; value = 2; } else value = 3;', true],
        ['if (flag) { if (other) return value; value = 2; } else value = 3;', false],
        ['if (flag) { if (other) value = 2; } else value = 3;', false],
        ['if (flag) return 0; else value = 3;', true],
    ];
    for (const [flow, dead] of cases) {
        const text = 'float Run(bool flag, bool other) {\n    float value = 1;\n    ' + flow + '\n    return value;\n}';
        assert.deepEqual(issues(text), dead ? [['value', 'initializer', text.indexOf('value = 1')]] : [], flow);
    }
});

test('models zero iterations, do-while entry, loop exits and loop-carried reads', () => {
    const cases = [
        ['while (flag) { value = 2; break; }', false],
        ['for (int i = 0; i < count; ++i) value = 2;', false],
        ['for (;;) { value = 2; break; }', true],
        ['do { value = 2; } while (flag);', true],
        ['do { if (flag) break; value = 2; } while (flag);', false],
        ['do { if (flag) continue; value = 2; } while (flag);', false],
        ['while (flag) { Use(value); value = 2; } value = 3;', false],
        ['while (flag) { value = 2; Use(value); } value = 3;', true],
        ['for (int i = 0; i < count; Use(value), ++i) { if (flag) continue; value = 2; }', false],
    ];
    for (const [flow, dead] of cases) {
        const text = 'float Run(bool flag, int count) {\n    float value = 1;\n    ' + flow + '\n    return value;\n}';
        assert.deepEqual(issues(text), dead ? [['value', 'initializer', text.indexOf('value = 1')]] : [], flow);
    }
});

test('keeps shadowing, static locals and out parameter writes distinct', () => {
    const text = [
        'float Run(out float target) {',
        '    float value = 1;',
        '    {',
        '        float value = 2;',
        '        value = 3;',
        '        Use(value);',
        '    }',
        '    static float persistent = 0;',
        '    persistent = 3;',
        '    persistent = 4;',
        '    Use(persistent);',
        '    target = 2;',
        '    target = 4;',
        '    return value;',
        '}',
    ].join('\n');
    assert.deepEqual(issues(text), [['value', 'initializer', text.indexOf('value = 2')]]);
});

test('does not turn partial, compound, embedded or chained writes into deletions or duplicate unread diagnostics', () => {
    const text = [
        'float Run(bool flag) {',
        '    float value = 1;',
        '    float other = 2;',
        '    float3 components = 0;',
        '    float indexed[2];',
        '    float unread = 9;',
        '    unread = 10;',
        '    if ((value = 2) > 0) Consume(value);',
        '    value += 3;',
        '    ++value;',
        '    components.xy = 2;',
        '    indexed[0] = 7;',
        '    (value = other = 2);',
        '    value = 3, other = 4;',
        '    Consume(value, other, components, indexed);',
        '    return value;',
        '}',
    ].join('\n');
    const result = diagnostics(text);
    const start = text.indexOf('unread');
    assert.deepEqual(result.locals, [{name:'unread', start, end:start + 6, assigned:true}]);
    assert.deepEqual(result.assignments, []);
});

test('keeps quick fixes out of unbraced branches, for headers and nonliteral initializers', () => {
    const text = [
        'float Run(bool flag) {',
        '    float value = Sample();',
        '    value = 1;',
        '    if (flag)',
        '        value = 2;',
        '    value = 3;',
        '    for (value = 4; flag; value = 5) {',
        '        value = 6;',
        '        Consume(value);',
        '    }',
        '    value = 7;',
        '    return value;',
        '}',
    ].join('\n');
    const {assignments} = diagnostics(text);
    assert.deepEqual(assignments.map(issue => [issue.start, Boolean(issue.removal)]), [
        ['value = Sample()', false], ['value = 1', true], ['value = 2', false],
        ['value = 3', true], ['value = 4', false], ['value = 5', false],
    ].map(([needle, fixable]) => [text.indexOf(needle), fixable]));
});
