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
