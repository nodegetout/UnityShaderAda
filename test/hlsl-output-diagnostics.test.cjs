const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslOutputArgumentIssues} = require('../out/hlslOutputDiagnostics');

const main = 'file:///Assets/Test.hlsl';
const header = 'file:///Assets/Functions.hlsl';

function check(text, options = {}) {
    const active = {uri: main, text, offset: options.offset ?? 0, uncertain: options.uncertain};
    return hlslOutputArgumentIssues([active], active, [active, ...(options.includes ?? [])], new Set(options.macros));
}

function fragments(text, issues, offset = 0) {
    return issues.map(issue => text.slice(issue.start - offset, issue.end - offset));
}

test('reports exact UTF-16 and CRLF ranges for literal, temporary and read-only output arguments', () => {
    const offset = 71;
    const text = [
        '// 🎨 put UTF-16 before the first reported argument',
        'void Store(out float output);',
        'void Update(inout float output);',
        'float Compute();',
        'void Run(const float parameter) {',
        '    const float constant = 2;',
        '    const float constants[2] = {1, 2};',
        '    float writable;',
        '    Store(1.25);',
        '    Store(Compute());',
        '    Update(writable + 1);',
        '    Store(constant);',
        '    Store(parameter);',
        '    Store(constants[1]);',
        '}',
    ].join('\r\n');
    const result = check(text, {offset});
    const expected = [
        ['Store(1.25)', '1.25', 'Store', 'out', 'a literal'],
        ['Store(Compute())', 'Compute()', 'Store', 'out', 'a temporary expression'],
        ['Update(writable + 1)', 'writable + 1', 'Update', 'inout', 'a temporary expression'],
        ['Store(constant)', 'constant', 'Store', 'out', 'read-only'],
        ['Store(parameter)', 'parameter', 'Store', 'out', 'read-only'],
        ['Store(constants[1])', 'constants[1]', 'Store', 'out', 'read-only'],
    ].map(([call, arg, name, kind, reason]) => {
        const start = offset + text.indexOf(call) + call.indexOf(arg);
        return {start, end: start + arg.length,
            message: `Argument 1 of ${name} must be writable for its ${kind} parameter (${reason}).`};
    });
    assert.deepEqual(result, expected);
});

test('distinguishes vector swizzles from named struct fields and accepts writable references', () => {
    const text = [
        'struct Struct { float2 xx; };',
        'void Store(out float2 output);',
        'void Run() {',
        '    float2 value;',
        '    float2 values[4];',
        '    Struct data;',
        '    Store(value.xx);',
        '    Store(value.rr);',
        '    Store(value.xy);',
        '    Store((value));',
        '    Store(((values[2])));',
        '    Store(data.xx);',
        '}',
    ].join('\n');
    const result = check(text);
    assert.deepEqual(fragments(text, result), ['value.xx', 'value.rr']);
    assert.ok(result.every(issue => issue.message.includes('swizzle with repeated components')));
});

test('only warns on output arguments when every viable overload agrees', () => {
    const text = [
        'void Default(out float destination, float factor = 1);',
        'void Mixed(out float destination);',
        'void Mixed(float2 input);',
        'void Mixed(out int destination, int requiredFlag);',
        'void Agree(out float destination);',
        'void Agree(inout int destination);',
        'void Run() {',
        '    Default(0.0);',
        '    Mixed(0.0);',
        '    Mixed(1, 2);',
        '    Agree(1);',
        '}',
    ].join('\n');
    const result = check(text);
    assert.deepEqual(fragments(text, result), ['0.0', '1', '1']);
    assert.deepEqual(result.map(issue => /of (\w+).*its (\w+) parameter/.exec(issue.message).slice(1)),
        [['Default', 'out'], ['Mixed', 'out'], ['Agree', 'output']]);
});

test('withholds guesses for macro- or variant-affected names, types, declarations and arguments', () => {
    const text = [
        'void Output(out float result);',
        'void OutputVector(out float2 result);',
        'void Run() {',
        '    float2 value;',
        '    Output(3);',
        '    OutputVector(value.xx);',
        '}',
    ].join('\n');
    assert.deepEqual(fragments(text, check(text, {macros:['Output']})), ['value.xx']);
    assert.deepEqual(fragments(text, check(text, {macros:['float2']})), ['3']);
    assert.deepEqual(check(text, {macros:['out']}), []);
    assert.deepEqual(check(text, {macros:['inout']}), []);
    const declaration = text.indexOf('OutputVector(out');
    const argument = text.indexOf('Output(3)') + 'Output('.length;
    assert.deepEqual(check(text, {uncertain:[{start:declaration, end:declaration + 'OutputVector'.length},
        {start:argument, end:argument + 1}]}), []);

    const supplied = [{uri:header, offset:20, text:'void External(out float result);',
        uncertain:[{start:20, end:52}]}];
    assert.deepEqual(check('void Run() { External(0); }', {includes:supplied}), []);
    assert.deepEqual(check('#define Output(x) x\n' + text).map(issue => issue.message.includes('OutputVector')), [true]);
});

test('models intrinsic outputs only when user declarations do not shadow them', () => {
    const calls = 'void Run() { float good; sincos(0, 1, good); frexp(0.0, 2.0); modf(0.0, 3.0); }';
    const initial = check(calls);
    assert.deepEqual(fragments(calls, initial), ['1', '2.0', '3.0']);
    assert.deepEqual(initial.map(issue => /of (\w+)/.exec(issue.message)[1]), ['sincos', 'frexp', 'modf']);
    const supplied = [{uri:header, offset:0, text:'void sincos(float x, float y, float z);\n' +
        'void frexp(float x, float y);\nvoid modf(float x, float y);'}];
    assert.deepEqual(check(calls, {includes:supplied}), []);
});

test('does not infer read-only from equal-scope duplicates, shadowed variables, or ambiguous includes', () => {
    const text = [
        'const float variable = 0;',
        'void Output(out float value);',
        'void Run(float parameter) {',
        '    float variable;',
        '    Output((variable));',
        '    Output(parameter);',
        '    { const float variable = 1; Output(variable); }',
        '    { const float duplicate = 1; float duplicate; Output(duplicate); }',
        '    Output(variable);',
        '    Output(external);',
        '}',
    ].join('\n');
    const result = check(text, {includes:[
        {uri:header, offset:0, text:'const float external = 1;'},
        {uri:'file:///Assets/Writable.hlsl', offset:0, text:'float external;'},
    ]});
    assert.deepEqual(fragments(text, result), ['variable']);
    assert.equal(result[0].start, text.indexOf('Output(variable); }') + 'Output('.length);
});

test('does not diagnose calls discarded inside known macro arguments', () => {
    const text = [
        '#define IGNORE(expression) 0',
        'void SetTone(out float tone);',
        'void Run() {',
        '    float ignored = IGNORE(SetTone(0.25));',
        '    SetTone(0.75);',
        '}',
    ].join('\n');
    assert.deepEqual(fragments(text, check(text)), ['0.75']);
    assert.deepEqual(check('void SetTone(out float tone);\nvoid Run() { IGNORE(SetTone(0.25)); }',
        {macros:['IGNORE']}), []);
});
