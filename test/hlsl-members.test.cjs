const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslMemberAccess, hlslStructs} = require('../out/hlslMembers');
const {analyzePreprocessor} = require('../out/preprocessor');

function member(source, base = 100) {
    const cursor = source.indexOf('|');
    return hlslMemberAccess({text: source.replace('|', ''), offset: base}, base + cursor);
}

test('identifies direct member edits with full suffix ranges and original offsets', () => {
    const source = '// 🎨\r\nreturn value.fi|eld;';
    const base = 100;
    for (const prefix of ['fi', '', 'field']) {
        const text = source.replace('fi|eld', prefix + '|' + 'field'.slice(prefix.length));
        assert.deepEqual(member(text), {receiver: 'value', receiverOffset: base + source.indexOf('value'),
            prefix, start: base + source.indexOf('fi|eld'), end: base + source.indexOf('fi|eld') + 5});
    }
    for (const suffix of ['', ';', ')', ',', ']', '}']) {
        assert.deepEqual(member('value.|' + suffix),
            {receiver: 'value', receiverOffset: 100, prefix: '', start: 106, end: 106});
    }
    assert.deepEqual(member('value . fi|eld'), {receiver: 'value', receiverOffset: 100, prefix: 'fi', start: 108, end: 113});
});

test('rejects non-identifier receivers and positions hidden in code trivia', () => {
    for (const source of [
        'obj -> value.fi|eld', 'ns::value.fi|eld', 'ns::value.inner.fi|eld', 'obj->value[i].fi|eld',
        'get().fi|eld', '(value).fi|eld', '2.fi|eld', '123value.fi|eld', '2.0|;', 'value.|.field', 'ordinary|',
        '// value.fi|eld', '/* value.fi|eld */', '"val.value.fi|eld"',
        'value. /* comment | */', '#define M value.fi|eld',
        '#define M \\\r\n value.fi|eld', 'value../* no */|', 'true.fi|eld',
    ]) assert.equal(member(source), undefined, source);
});

test('parses nested paths, preserving roots, index counts and full UTF-16 suffix ranges', () => {
    const base = 52;
    const source = '// 🎨\r\npayload.inner.rows [lookup(i + nested[j])][k].po|sition;';
    const start = base + source.indexOf('po|');
    assert.deepEqual(member(source, base), {
        receiver: 'payload', receiverOffset: base + source.indexOf('payload'),
        prefix: 'po', start, end: start + 'position'.length,
        parents: [{name: 'inner', indices: 0}, {name: 'rows', indices: 2}],
    });
    assert.deepEqual(member('elements[i][j].f|ield'), {
        receiver: 'elements', receiverOffset: 100, receiverIndices: 2,
        prefix: 'f', start: 115, end: 120,
    });
    assert.deepEqual(member('payload[i].inner.|;'), {
        receiver: 'payload', receiverOffset: 100, receiverIndices: 1,
        prefix: '', start: 117, end: 117, parents: [{name: 'inner', indices: 0}],
    });
});

test('rejects incomplete indices and bounds member-chain traversal', () => {
    for (const source of [
        'items[].fi|eld', 'items[  ].fi|eld', 'items[i.fi|eld', 'items[i +].fi|eld',
        'items[(i]].fi|eld', 'items[inner[]].fi|eld', 'items[i; j].fi|eld', 'items["i"].fi|eld',
        'items[i /* comment */].fi|eld', 'items /* comment */ [i].fi|eld',
        'payload.inner /* comment */ .fi|eld', 'get()[i].fi|eld', 'get().row[i].fi|eld',
        'elements' + '[i]'.repeat(5) + '.fi|eld',
        'payload' + '.parent'.repeat(8) + '.fi|eld',
        'items[' + 'i+'.repeat(80) + 'i].fi|eld',
        'items[' + 'i'.repeat(512) + '].fi|eld',
    ]) assert.equal(member(source), undefined, source);
    assert.equal(member('payload' + '.parent'.repeat(7) + '.fi|eld').parents.length, 7);
    assert.equal(member('elements' + '[i]'.repeat(4) + '.fi|eld').receiverIndices, 4);
});

test('indexes duplicate top-level structs with modifiers, semantics and varying declarators', async () => {
    const source = [
        'HLSLPROGRAM',
        '// 🎨',
        'struct Varyings;',
        'struct Varyings {',
        ' nointerpolation float4 position : SV_POSITION;',
        ' row_major float3x3 bases[2], other[COUNT][3];',
        ' vector<float, 4> sampleValue : TEXCOORD0, second : TEXCOORD1;',
        '};',
        '#if NEVER',
        'struct Varyings { float inactive; };',
        '#endif',
        'struct Varyings { half enabled; };',
        'void f() { struct Varyings { float local; }; }',
        'ENDHLSL',
    ].join('\r\n');
    const base = 17;
    const active = await analyzePreprocessor(source, new Map());
    const result = hlslStructs({text: active.text, offset: base}, 'Varyings');
    function field(name, type) {
        const start = base + source.indexOf(name);
        return {name, type, start, end: start + name.length};
    }
    assert.deepEqual(result, [
        {fields: [field('position', 'float4'), field('bases', 'float3x3[2]'), field('other', 'float3x3[COUNT][3]'),
            field('sampleValue', 'vector<float,4>'), field('second', 'vector<float,4>')]},
        {fields: [field('enabled', 'half')]},
    ]);
});

test('filters inherited declarations, macros, strings and method members', () => {
    const source = [
        '#define GENERATED \\',
        'struct Value { float generated; };',
        'const string example = "struct Value { float inString; };";',
        'struct Value : Parent { float inherit; };',
        'struct Value {',
        ' float scalar;',
        ' float Method(float input) : TEXCOORD0 { return input; }',
        ' float Prototype(float argument);',
        ' DECLARE_FIELD(example);',
        ' float afterMethod;',
        '};',
        'struct Value { float missing',
    ].join('\n');
    const structures = hlslStructs({text: source, offset: 1}, 'Value');
    assert.deepEqual(structures.map(item => item.fields.map(field => field.name)), [['scalar', 'afterMethod']]);
    assert.deepEqual(hlslStructs({text: source, offset: 0}, 'Value[]'), []);
});
