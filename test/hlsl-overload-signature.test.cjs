const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslSignatures} = require('../out/hlslSignatures');
const {hlslActiveSignature} = require('../out/hlslSignatureSelection');

function select(declarations, marked, name = 'Choose', macros) {
    const signatures = hlslSignatures([{text: declarations.join('\n'), offset: 0}], name);
    assert.equal(signatures.length, declarations.length);
    const cursor = marked.indexOf('|');
    assert.ok(cursor >= 0, marked);
    const text = marked.slice(0, cursor) + marked.slice(cursor + 1);
    const offset = 147;
    return hlslActiveSignature(signatures, {text, offset}, offset + cursor, macros);
}

test('chooses exact same-arity overloads for float, float2 and uint at UTF-16 offsets', () => {
    const declarations = ['float Choose(float x);', 'float Choose(float2 x);', 'float Choose(uint x);'];
    for (const [expression, index] of [['float(0)', 0], ['float2(1, 2)', 1], ['uint(3)', 2]]) {
        assert.equal(select(declarations, '// 🎨 CRLF prefix\r\nvoid Run() { Choose(|' + expression + '); }'), index);
    }
});

test('inspects later arguments of a complete call even while the caret is in the first argument', () => {
    const declarations = [
        'float Choose(float x, uint y);', 'float Choose(float x, float2 y);', 'float Choose(float x, float y);'
    ];
    assert.equal(select(declarations, 'void Run() { Choose(fl|oat(1), float2(2, 3)); }'), 1);
    assert.equal(select(declarations, 'void Run() { Choose(|float(1), float(0)); }'), 2);
});

test('uses a completed exact prefix for a call still being written after a comma', () => {
    const declarations = [
        'float Choose(float x);', 'float Choose(float x, float y);', 'float Choose(float2 x, float y);'
    ];
    assert.equal(select(declarations, 'void Run() { Choose(float2(1,2), |'), 2);
    assert.equal(select(declarations, 'void Run() { Choose(float(1), |'), 1);
});

test('accepts omitted default arguments and falls back to stable arity when exact selection is ambiguous', () => {
    const declarations = [
        'float Choose(float x);', 'float Choose(float2 x, float y = 0.5);', 'float Choose(float2 x, uint y);'
    ];
    assert.equal(select(declarations, 'void Run() { Choose(|float2(1,2)); }'), 1);
    assert.equal(select(declarations, 'void Run() { Choose(Mystery, |'), 1);
    const ties = ['float Choose(float x, uint y);', 'float Choose(float x, float2 y);'];
    assert.equal(select(ties, 'void Run() { Choose(float(1), |'), 0);
});

test('does not assume the lexical type of a macro-controlled argument', () => {
    const declarations = ['float Choose(float x);', 'float Choose(float2 x);'];
    const source = 'void Run(float2 value) { Choose(va|lue); }';
    assert.equal(select(declarations, source), 1);
    assert.equal(select(declarations, source, 'Choose', new Set(['value'])), 0);
});

test('treats the legacy GLES2 uint alias as inactive only when the graphics API is known', async () => {
    const path = require('node:path');
    const {analyzeVariant} = require('../out/variantAnalysis');
    const {unknownMacro} = require('../out/preprocessor');
    const file = path.resolve('fixture', 'Legacy.cginc');
    const text = [
        '#ifdef SHADER_API_GLES',
        '#define uint int',
        'float legacy;',
        '#else',
        'float modern;',
        '#endif',
        'uint value;'
    ].join('\r\n');
    const pass = {file, segments: [{text, offset: 0}]};
    const scan = environment => analyzeVariant(pass, file, text.indexOf('uint value'), new Map(),
        async name => name === file ? text : undefined, async () => undefined, () => false, environment);
    for (const graphicsApi of ['metal', 'gles3', 'd3d11']) {
        const result = await scan({graphicsApi});
        assert.equal(result.complete, true);
        assert.match(result.active.segments[0].text, /float modern;/);
        assert.doesNotMatch(result.active.segments[0].text, /float legacy;|#define uint int/);
        assert.equal(result.active.cursorMacros.has('uint'), false);
    }
    const automatic = await scan({});
    assert.match(automatic.active.segments[0].text, /float legacy;/);
    assert.match(automatic.active.segments[0].text, /float modern;/);
    assert.equal(automatic.active.cursorMacros.get('SHADER_API_GLES'), unknownMacro);
    assert.equal(automatic.active.cursorMacros.get('uint'), unknownMacro);
});
