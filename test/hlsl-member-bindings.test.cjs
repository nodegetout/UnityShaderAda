const assert = require('node:assert/strict');
const {test} = require('node:test');
const {bindHlslMember} = require('../out/hlslMemberBindings');
const {hlslMemberAccess} = require('../out/hlslMembers');
const {analyzePreprocessor, unknownMacro} = require('../out/preprocessor');

const main = 'file:///Assets/Surface.shader';
const include = 'file:///Assets/Types.hlsl';
const typeDefs = 'struct Outer { float outerField; };\nstruct Inner { half innerField; };\n';

function bind(beforeCursor, afterCursor = '', shared = [], macros = []) {
    const active = {uri: main, text: beforeCursor + afterCursor, offset: 42};
    const access = hlslMemberAccess(active, active.offset + beforeCursor.length);
    assert.ok(access);
    return bindHlslMember([active], main, [active, ...shared], access, new Set(macros));
}

function fields(result) {
    return result?.fields.map(field => field.name);
}

test('rejects same-scope repeated receivers and binds the nearest declaration in nested scopes', () => {
    assert.equal(bind(typeDefs + 'void f() { Outer value; Inner value; value.', '; }'), undefined);
    assert.equal(bind(typeDefs + 'void f() { Outer value; Outer value; value.', '; }'), undefined);
    assert.deepEqual(fields(bind(typeDefs + 'void f() { Outer value; { Inner value; value.', '; } }')), ['innerField']);
    assert.deepEqual(fields(bind(typeDefs + 'void f() { Outer value; { Inner value; } value.', '; }')), ['outerField']);
});

test('resolves fields in an ordinary guarded include and withholds unevaluated conditional fields', () => {
    const text = [
        '#ifndef PROJECT_TYPES_HLSL',
        '#define PROJECT_TYPES_HLSL',
        'struct Surface {',
        '    half3 normal;',
        '    #if FEATURE',
        '    half detail;',
        '    #endif',
        '};',
        '#endif',
        '',
    ].join('\r\n');
    const result = bind('void f(Surface value) { value.', '; }', [{uri: include, text, offset: 15}]);
    const normal = 15 + text.indexOf('normal');
    assert.deepEqual(result, {type: 'Surface', uri: include,
        fields: [{name: 'normal', type: 'half3', start: normal, end: normal + 6}]});
});

test('honors evaluated inactive and uncertain variant ranges for receiver and fields', async () => {
    const text = [
        'struct Surface {',
        ' float always;',
        ' #if VARIANT',
        ' float enabled;',
        ' #else',
        ' float disabled;',
        ' #endif',
        ' #if MAYBE',
        ' float uncertain;',
        ' #endif',
        '};',
    ].join('\n');
    const offset = 15;
    const evaluated = await analyzePreprocessor(text, new Map([['VARIANT', '1'], ['MAYBE', unknownMacro]]));
    const source = {uri: include, text: evaluated.text, offset,
        uncertain: evaluated.uncertain.map(({start, end}) => ({start: offset + start, end: offset + end}))};
    assert.ok(source.uncertain.length);
    assert.deepEqual(fields(bind('void f(Surface value) { value.', '; }', [source])), ['always', 'enabled']);

    const root = 'void f() {\n#if MAYBE\nSurface value;\n#endif\nvalue.;\n}';
    const semicolon = root.indexOf('value.') + 'value.'.length;
    const evaluatedRoot = await analyzePreprocessor(root, new Map([['MAYBE', unknownMacro]]));
    const active = {uri: main, offset: 0, text: evaluatedRoot.text, uncertain: evaluatedRoot.uncertain};
    const access = hlslMemberAccess(active, semicolon);
    assert.ok(access);
    assert.equal(bindHlslMember([active], main, [active, source], access, new Set()), undefined);
});

test('rejects macro receivers, macro types and arrays, and hides macro-named fields', () => {
    const before = typeDefs + 'void f() { Outer value; value.';
    assert.equal(bind(before, '; }', [], ['value']), undefined);
    assert.equal(bind(before, '; }', [], ['Outer']), undefined);
    assert.deepEqual(fields(bind(before, '; }', [], ['outerField'])), []);
    assert.equal(bind(typeDefs + 'void f() { Outer value[2]; value.', '; }'), undefined);
});

const leafUri = 'file:///Assets/Leaf.hlsl';
const middleUri = 'file:///Assets/Middle.hlsl';
const recordText = '// 🎨\r\nstruct Leaf { float3 position : POSITION; half weight; };';
const leaf = {uri: leafUri, text: recordText, offset: 171};
const middle = {uri: middleUri, text: 'struct Layer { Leaf rows[4][2]; Leaf scalar; };', offset: 23};
const head = 'struct Payload { Layer inner; Layer layers[3][5]; };\n';

test('resolves multidimensional receiver and member arrays across three source files', () => {
    const before = head + 'void run() { Payload values[3][2]; values[i][j].inner.rows[k][l].po';
    const result = bind(before, 'sition; }', [middle, leaf]);
    const position = leaf.offset + recordText.indexOf('position');
    const weight = leaf.offset + recordText.indexOf('weight');
    assert.deepEqual(result, {uri: leafUri, type: 'Leaf', fields: [
        {name: 'position', type: 'float3', start: position, end: position + 'position'.length},
        {name: 'weight', type: 'half', start: weight, end: weight + 'weight'.length},
    ]});

    assert.deepEqual(fields(bind(head + 'void run() { Payload value; value.layers[i][j].rows[k][l].',
        '; }', [middle, leaf])), ['position', 'weight']);
});

test('requires exactly the declared rank at the root and every intermediate field', () => {
    const declarations = head + 'void run() { Payload matrix[3][2]; Payload scalar; ';
    for (const path of [
        'matrix.inner.scalar.', 'matrix[i].inner.scalar.', 'matrix[i][j][k].inner.scalar.',
        'scalar[i].inner.scalar.', 'scalar.inner[i].scalar.',
        'scalar.inner.rows.', 'scalar.inner.rows[i].', 'scalar.inner.rows[i][j][k].',
        'scalar.layers[i].rows[i][j].', 'scalar.layers[i][j].scalar[i].',
    ]) {
        assert.equal(bind(declarations + path, '; }', [middle, leaf]), undefined, path);
    }
    assert.deepEqual(fields(bind(declarations + 'matrix[i][j].inner.scalar.', '; }', [middle, leaf])),
        ['position', 'weight']);
});

test('rejects ambiguous and uncertain fields at either intermediate hop', async () => {
    const access = 'void run() { Payload value; value.inner.scalar.';
    const duplicateHead = 'struct Payload { Layer inner; Layer inner; };\n';
    const duplicateMiddle = {uri: middleUri, text: 'struct Layer { Leaf scalar; Leaf scalar; };', offset: 5};
    assert.equal(bind(duplicateHead + access, '; }', [middle, leaf]), undefined);
    assert.equal(bind(head + access, '; }', [duplicateMiddle, leaf]), undefined);
    assert.equal(bind(head + access, '; }', [middle, leaf,
        {uri: 'file:///Assets/Duplicate.hlsl', text: middle.text, offset: 0}]), undefined);

    const conditionalHead = [
        'struct Payload {',
        '#if MAYBE',
        'Layer inner;',
        '#endif',
        '};',
        access,
    ].join('\n');
    assert.equal(bind(conditionalHead, '; }', [middle, leaf]), undefined);
    const raw = 'struct Layer {\n#if MAYBE\nLeaf scalar;\n#endif\n};';
    const evaluated = await analyzePreprocessor(raw, new Map([['MAYBE', unknownMacro]]));
    const maybeMiddle = {uri: middleUri, offset: 0, text: evaluated.text, uncertain: evaluated.uncertain};
    assert.ok(maybeMiddle.uncertain.length);
    assert.equal(bind(head + access, '; }', [maybeMiddle, leaf]), undefined);
});
