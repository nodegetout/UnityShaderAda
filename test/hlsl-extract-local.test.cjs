const assert = require('node:assert/strict');
const {test} = require('node:test');
const {extractHlslLocal} = require('../out/hlslExtractLocal');

function extract(text, needle, options = {}) {
    const offset = options.offset ?? 0;
    const index = options.at ?? text.indexOf(needle);
    assert.equal(text.slice(index, index + needle.length), needle);
    return extractHlslLocal({text, offset}, {start: offset + index, end: offset + index + needle.length},
        [{file:'/Assets/Fixture.hlsl', text}, ...(options.includes ?? [])], new Set(options.macros), options.lineSensitive, new Set(options.aliases));
}

function apply(text, offset, plan) {
    const changes = [{start:plan.insertion.start, end:plan.insertion.start, text:plan.insertion.text}, ...plan.replacements];
    let output = text;
    for (const change of changes.sort((left, right) => right.start - left.start || right.end - left.end)) {
        output = output.slice(0, change.start - offset) + change.text + output.slice(change.end - offset);
    }
    return output;
}

test('preserves precedence, exact UTF-16 selection and CRLF in a typed extraction', () => {
    const text = [
        '// 彩色 🎨',
        'float Run(float scale, float bias) {',
        '    return bias + scale * 2.0f;',
        '}',
    ].join('\r\n');
    const offset = 42;
    const selected = 'scale * 2.0f';
    const start = offset + text.indexOf(selected);
    const plans = extract(text, selected, {offset});
    assert.deepEqual(plans, [{name:'extractedValue', insertion:{start:offset + text.indexOf('return'),
        text:'const float extractedValue = scale * 2.0f;\r\n    '},
    replacements:[{start, end:start + selected.length, text:'extractedValue'}]}]);
    assert.match(apply(text, offset, plans[0]), /const float extractedValue = scale \* 2\.0f;\r\n    return bias \+ extractedValue;/);
    assert.deepEqual(extract(text, 'bias + scale', {offset}), []);
    assert.deepEqual(extract(text, 'scale * 2.0', {offset}), []);
    assert.equal(extract(text, ' scale * 2.0f', {offset})[0].replacements[0].start, start);
});

test('keeps uint overload selection, handles typed vector/matrix/array expressions and rejects ambiguous literal type', () => {
    const scalar = 'uint Run(uint index) { return Pick(index + 1u); }';
    const overloads = [{file:'/Assets/Pick.hlsl', text:'uint Pick(uint x);\nuint Pick(float x);'}];
    const scalarPlan = extract(scalar, 'index + 1u', {includes:overloads})[0];
    assert.equal(scalarPlan.insertion.text, 'const uint extractedValue = index + 1u; ');
    assert.match(apply(scalar, 0, scalarPlan), /Pick\(extractedValue\)/);
    assert.deepEqual(extract(scalar, '1u', {includes:overloads})[0].insertion.text,
        'const uint extractedValue = 1u; ');

    const vectors = [
        'float4 Run(float2 coeff, float2x3 matrixValue) {',
        '    float3 rows[2];',
        '    float2 vectorUse = coeff.yx + float2(1.0f, 2.0f);',
        '    float2x3 matrixUse = matrixValue * 2.0f;',
        '    return float4(rows[0] + matrixValue[1], 1.0f);',
        '}',
    ].join('\n');
    assert.equal(extract(vectors, 'coeff.yx + float2(1.0f, 2.0f)')[0].insertion.text,
        'const float2 extractedValue = coeff.yx + float2(1.0f, 2.0f);\n    ');
    assert.equal(extract(vectors, 'matrixValue * 2.0f')[0].insertion.text,
        'const float2x3 extractedValue = matrixValue * 2.0f;\n    ');
    assert.equal(extract(vectors, 'rows[0] + matrixValue[1]')[0].insertion.text,
        'const float3 extractedValue = rows[0] + matrixValue[1];\n    ');
    assert.deepEqual(extract(vectors, 'rows', {at:vectors.lastIndexOf('rows')}), []);
    assert.deepEqual(extract(vectors, '2.0', {at:vectors.lastIndexOf('2.0')}), []);
    assert.deepEqual(extract('float Run() { return 1.5; }', '1.5'), []);
});

test('offers same-block matches only across stable dependency reads and bindings', () => {
    const expression = 'value * 2.0f';
    const lines = [
        'float Run(float value) {',
        '    float earlier = value * 2.0f;',
        '    { float value = 4.0f; float shadowed = value * 2.0f; }',
        '    float beforeWrite = value * 2.0f;',
        '    value = 3.0f;',
        '    float first = value * 2.0f;',
        '    float second = value * 2.0f;',
        '    return first + second + (value * 2.0f);',
        '}',
    ];
    const text = lines.join('\n');
    const at = text.indexOf(expression, text.indexOf('float second'));
    const [single, batch] = extract(text, expression, {at});
    assert.deepEqual(single.replacements.map(item => item.start), [at]);
    assert.deepEqual(batch.replacements.map(item => item.start), [
        text.indexOf(expression, text.indexOf('float first')), at, text.lastIndexOf(expression),
    ]);
    assert.equal(batch.insertion.start, text.indexOf('float first'));
    const edit = apply(text, 0, batch);
    assert.match(edit, /float shadowed = value \* 2\.0f;/);
    assert.match(edit, /float beforeWrite = value \* 2\.0f;/);
    assert.match(edit, /float first = extractedValue;/);
    assert.match(edit, /float second = extractedValue;/);
});

test('preserves physical line positions when another function or context uses source-line information', () => {
    const expression = 'value +\r\n        2.0f';
    const text = [
        'float Run(float value) {',
        '    return ' + expression + ';',
        '}',
        'int Diagnostic() { return __LINE__; }',
    ].join('\r\n');
    const lineCountAt = (value, marker) => value.slice(0, value.indexOf(marker)).split('\r\n').length;
    const edit = extract(text, expression)[0];
    assert.ok(edit);
    assert.equal(edit.insertion.text.includes('\r'), false);
    assert.equal(edit.replacements[0].text, 'extractedValue\r\n');
    const transformed = apply(text, 0, edit);
    assert.equal(lineCountAt(transformed, '__LINE__'), lineCountAt(text, '__LINE__'));
    const standalone = text.split('\r\nint Diagnostic')[0];
    const inherited = extract(standalone, expression, {lineSensitive:true})[0];
    assert.equal(inherited.insertion.text.includes('\r'), false);
    assert.equal(inherited.replacements[0].text, 'extractedValue\r\n');
});

test('refuses macro, lazy, unbraced, writable and side-effect-crossing extractions', () => {
    const invalid = [
        ['float Run(float x) { return x * MACRO; }', 'x * MACRO', {macros:['MACRO']}],
        ['float Run(float x) {\n#define FACTOR 2\n return x + 2.0f;\n}', 'x + 2.0f'],
        ['float Run(float x, bool flag) { return flag ? x + 2.0f : 0; }', 'x + 2.0f'],
        ['bool Run(float x, bool flag) { return flag && x > 2.0f; }', 'x > 2.0f'],
        ['bool Run(float x, bool flag) { return flag || x > 2.0f; }', 'x > 2.0f'],
        ['float Run(float x, bool flag) { if (flag) x = x + 2.0f; return x; }', 'x + 2.0f'],
        ['float Run(float x, bool flag) { while (flag) x = x + 2.0f; return x; }', 'x + 2.0f'],
        ['void Modify(out float x); void Run(float x) { Modify(x); }', 'x'],
        ['float Run(float x) { return Update(x) + x * 2.0f; }', 'x * 2.0f'],
        ['float Run(float x) { return x * 2.0f + Update(x); }', 'x * 2.0f'],
        ['float Run(float x) { return Combine(x + 2.0f, Update(x)); }', 'x + 2.0f',
            {includes:[{file:'/Assets/Combine.hlsl', text:'float Combine(float a, float b);'}]}],
    ];
    for (const [text, needle, options] of invalid) {
        const at = needle === 'x' ? text.lastIndexOf('x') : undefined;
        assert.deepEqual(extract(text, needle, {...options, at}), [], text);
    }
});

test('refuses shared switch-case scope and allows an explicit case block', () => {
    const expression = 'value + 2.0f';
    const lines = [
        'float Run(int mode, float value) {',
        '    switch(mode) {',
        '    case 0:',
        '        Consume(value);',
        '        value = ' + expression + ';',
        '        break;',
        '    case 1:',
        '        value = 0.0f;',
        '        break;',
        '    }',
        '    return value;',
        '}',
    ];
    assert.deepEqual(extract(lines.join('\n'), expression), []);
    lines[2] += ' {';
    lines.splice(6, 0, '    }');
    const braced = lines.join('\n');
    const edit = extract(braced, expression)[0];
    assert.ok(edit);
    assert.equal(edit.insertion.start, braced.indexOf('value = ' + expression));
    assert.match(apply(braced, 0, edit), /case 0: \{[\s\S]*?const float extractedValue = value \+ 2\.0f;/);
});

test('keeps explicit numeric casts under Unity aliases and uses only the original destination to fix contextual types', () => {
    const aliasSource = 'uint Run(uint value) { return (uint)(value + 1u); }';
    const aliases = {aliases:['uint']};
    assert.deepEqual(extract(aliasSource, 'value + 1u', aliases), []);
    const cast = extract(aliasSource, '(uint)(value + 1u)', aliases)[0];
    assert.equal(cast.insertion.text, 'const uint extractedValue = (uint)(value + 1u); ');

    const mixed = 'float Run(float value) { float y = value * 2; return y; }';
    assert.equal(extract(mixed, 'value * 2')[0].insertion.text, 'const float extractedValue = value * 2; ');

    const source = 'float Run() { float a = 0.5 + 0.25; uint b = 0.5 + 0.25; return a + b; }';
    const expression = '0.5 + 0.25';
    const first = extract(source, expression);
    const second = extract(source, expression, {at:source.lastIndexOf(expression)});
    assert.equal(first.length, 1);
    assert.equal(second.length, 1);
    assert.equal(first[0].insertion.text, 'const float extractedValue = 0.5 + 0.25; ');
    assert.equal(second[0].insertion.text, 'const uint extractedValue = 0.5 + 0.25; ');
});
