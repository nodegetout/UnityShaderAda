const assert = require('node:assert/strict');
const {test} = require('node:test');
const {inlineHlslLocal} = require('../out/hlslInlineLocal');
const {findLocalBinding} = require('../out/sourceSymbols');
const {hlslRefactorContext} = require('../out/hlslRefactorMacros');

function plan(text, needle, {offset = 0, macros = [], includes = []} = {}) {
    const segment = {text, offset};
    const at = text.indexOf(needle);
    assert.notEqual(at, -1, needle);
    const context = new Set(macros);
    const binding = findLocalBinding(segment, offset + at, context);
    return binding && inlineHlslLocal(segment, binding, [{file:'/Assets/Shader.hlsl', text}, ...includes], context);
}

function rewrite(text, offset, edit) {
    const fixes = [...edit.replacements.map(span => ({...span, text:edit.text})), {...edit.removal, text:edit.removal.newText}];
    let result = text;
    for (const change of fixes.sort((left, right) => right.start - left.start)) {
        result = result.slice(0, change.start - offset) + change.text + result.slice(change.end - offset);
    }
    return result;
}

test('preserves assignment-time conversion and overload selection with exact UTF-16 CRLF spans', () => {
    const text = [
        '// 🎨 Unicode before the declaration',
        'float Select(float value);',
        'float Select(int value);',
        'float Run() {',
        '    // retain this comment',
        '    int captured = 1.75;',
        '    return Select(captured) + captured;',
        '}',
        '',
    ].join('\r\n');
    const offset = 39;
    const original = '    int captured = 1.75;\r\n';
    const removalStart = offset + text.indexOf(original);
    const replacementStarts = [text.indexOf('captured)'), text.indexOf('captured;')].map(start => offset + start);
    const edit = plan(text, 'captured =', {offset});
    assert.deepEqual(edit, {removal:{start:removalStart, end:removalStart + original.length, newText:''},
        replacements:replacementStarts.map(start => ({start, end:start + 'captured'.length})),
        text:'((int)(1.75))'});
    assert.equal(rewrite(text, offset, edit), text.replace(original, '')
        .replace('Select(captured) + captured', 'Select(((int)(1.75))) + ((int)(1.75))'));
});

test('duplicates only pure expressions with stable dependencies and preserves unrelated shadowed names', () => {
    const text = [
        'float Run(float2 inputValue, bool useFallback) {',
        '    const float factor = 3;',
        '    float total = useFallback ? factor : inputValue.y * factor;',
        '    float first = total;',
        '    { float total = 7; first += total; }',
        '    return total + first;',
        '}',
    ].join('\n');
    const edit = plan(text, 'total = useFallback');
    assert.equal(edit?.text, '((float)(useFallback ? factor : inputValue.y * factor))');
    assert.deepEqual(edit.replacements.map(span => span.start),
        [text.indexOf('total;'), text.indexOf('total + first')]);
    assert.match(rewrite(text, 0, edit), /\{ float total = 7; first \+= total; \}/);

    const generic = 'float2 Run(float x) { vector<float, 2> pair = vector<float, 2>(x, (float)x); return pair; }';
    assert.equal(plan(generic, 'pair =')?.text, '((vector<float,2>)(vector<float, 2>(x, (float)x)))');
    const trailing = 'float Run() {\n    float value = 2; // attached note\n    return value;\n}';
    const updated = rewrite(trailing, 0, plan(trailing, 'value ='));
    assert.match(updated, /\n     \/\/ attached note\n/);
});

test('rejects writes through grouping, swizzles, indexes, increments, output calls and unknown generic calls', () => {
    const cases = [
        ['(value) = float2(3, 4);', ''],
        ['value.x = 2;', ''],
        ['value[0] += 2;', ''],
        ['++(value).x;', ''],
        ['(value.x)++;', ''],
        ['Mutate(value);', 'void Mutate(out float2 output);\n'],
        ['Mutate((value).xy);', 'void Mutate(inout float2 output);\n'],
        ['Unresolved<float2>(value);', ''],
        ['Mixed(value);', 'void Mixed(float2 output);\nvoid Mixed(out float3 output);\n'],
    ];
    for (const [use, prelude] of cases) {
        const text = prelude + 'float2 Run() { float2 value = float2(1, 2); ' + use + ' return value; }';
        assert.equal(plan(text, 'value = float2'), undefined, use);
    }
    const safe = 'float2 Run() { float2 value = float2(1, 2); Use(value); return value; }';
    assert.ok(plan(safe, 'value = float2', {includes:[{file:'/Assets/Shared.hlsl', text:'void Use(float2 input);'}]}));
});

test('blocks macros, conditional regions, unsupported declarations and side-effecting initializers', () => {
    const candidates = [
        'float Run() { float value = World(); return value; }',
        'float Run(float input) { float value = input++; return value; }',
        'float Run(float input) { float value = (input = 3); return value; }',
        'float Run() { float value = /* do not erase */ 4; return value; }',
        'float Run() { float value = 1, other = 2; return value + other; }',
        'float Run() { static float value = 1; return value; }',
        'float Run() { for (float value = 1; value < 2; value++) Consume(value); return 0; }',
        'float Run() {\n#if MODE\nfloat value = 1;\nreturn value;\n#endif\n}',
        'float Run() { float value = FEATURE; return value; }',
    ];
    for (const text of candidates) assert.equal(plan(text, 'value =', {macros:['FEATURE']}), undefined, text);
    const invocation = 'float Run() { float value = 1; return MAYBE(value); }';
    assert.equal(plan(invocation, 'value =', {macros:['MAYBE']}), undefined);
});

test('requires the initializer dependencies to stay bound and unchanged at every replacement', () => {
    const cases = [
        'float Run(float input) { float value = input + 1; input = 2; return value; }',
        'float Run(float input) { float value = input + 1; { float input = 2; return value; } }',
        'float Run(float input) { float value = input + 1; Unknown(input); return value; }',
        'void Rewrite(out float output); float Run(float input) { float value = input; Rewrite(input); return value; }',
        'float Run(float2 input) { float value = input.x; input[0] = 3; return value; }',
        'float globalValue; float Run() { float value = globalValue; return value; }',
        'float Run() { float value = value + 1; return value; }',
    ];
    for (const text of cases) assert.equal(plan(text, 'value ='), undefined, text);
    const stable = 'float Run(float input) { float value = input + 1; { float input = 2; Consume(input); } return value; }';
    const edit = plan(stable, 'value =');
    assert.equal(edit?.text, '((float)(input + 1))');
    assert.equal(edit.replacements.length, 1);
});

test('preserves every original newline when a source-line builtin is referenced elsewhere', () => {
    const inFunction = [
        'float Run() {', '    float value = 1;', '    return value + __LINE__;', '}',
    ].join('\n');
    assert.equal(plan(inFunction, 'value ='), undefined);
    const otherFunction = [
        'float Run() {', '    float value = 1 +', '        2;', '    return value;', '}',
        'float SourceLine() { return __LINE__; }',
    ].join('\r\n');
    const edit = plan(otherFunction, 'value =');
    assert.equal(edit?.removal.newText, '\r\n\r\n');
    const updated = rewrite(otherFunction, 0, edit);
    assert.equal(updated.slice(0, updated.indexOf('__LINE__')).split('\r\n').length,
        otherFunction.slice(0, otherFunction.indexOf('__LINE__')).split('\r\n').length);

    const throughMacro = 'float Run() {\r\n    float value = 1;\r\n    return value;\r\n}';
    const include = {file:'/Assets/Shared.hlsl', text:'#define SOURCE_LINE __LINE__'};
    assert.equal(plan(throughMacro, 'value =', {includes:[include]})?.removal.newText, '\r\n');
    assert.equal(plan(throughMacro, 'value =')?.removal.newText, '');
});

test('does not inline a potential output of a builtin hidden by a conditional overload', () => {
    const text = [
        '#if CUSTOM',
        'void sincos(float angle, float sine, float cosine);',
        '#endif',
        'float Run() {',
        '    float value = 1;',
        '    float other;',
        '    sincos(0, value, other);',
        '    return value;',
        '}',
    ].join('\n');
    assert.equal(plan(text, 'value ='), undefined);
    assert.equal(plan(text.replace('#if CUSTOM\n', '').replace('#endif\n', ''), 'value ='), undefined);
    assert.equal(plan(text.replaceAll('sincos', 'CustomWrite'), 'value ='), undefined);
});

test('recognizes only stable same-shape numeric aliases through the surrounding Unity sources', async () => {
    const mainFile = '/Assets/Shader.hlsl';
    const sharedFile = '/Assets/UnityAlias.cginc';
    const base = '#include "UnityAlias.cginc"\nuint Run() { uint value = 2; return value; }';
    const contextFor = (text, aliasText) => hlslRefactorContext([{file:mainFile, text}],
        async file => file === sharedFile ? aliasText : undefined,
        async (_file, specifier) => specifier === 'UnityAlias.cginc' ? sharedFile : undefined, () => false);
    const allowed = await contextFor(base, '#define uint int\n#define half float');
    assert.deepEqual([...allowed.numericAliases].sort(), ['half', 'uint']);
    const segment = {text:base, offset:0};
    const cursor = base.indexOf('value =');
    assert.equal(findLocalBinding(segment, cursor, allowed.macros), undefined);
    const binding = findLocalBinding(segment, cursor, allowed.macros, allowed.numericAliases);
    assert.ok(binding);
    const guardedMacros = new Set([...allowed.macros].filter(name => !allowed.numericAliases.has(name)));
    assert.equal(inlineHlslLocal(segment, binding, allowed.sources, guardedMacros)?.text, '((uint)(2))');

    for (const [type, aliasText, pragma] of [
        ['float2', '#define float2 int3', ''],
        ['uint', '#define uint int\n#define int uint', ''],
        ['uint', '#define uint (int)', ''],
        ['uint', '#define uint int', '#pragma kernel Run uint=1\n'],
        ['half', '#define half float', '#pragma multi_compile _ half\n'],
    ]) {
        const text = pragma + base.replaceAll('uint', type);
        const context = await contextFor(text, aliasText);
        assert.equal(context.numericAliases.has(type), false, aliasText + pragma);
        assert.equal(findLocalBinding({text, offset:0}, text.indexOf('value ='), context.macros, context.numericAliases),
            undefined, aliasText + pragma);
    }
});
