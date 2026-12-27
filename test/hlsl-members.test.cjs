const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslMemberAccess, hlslMemberSites, hlslStructs} = require('../out/hlslMembers');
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
        'object.get().fi|eld', 'ptr->get().fi|eld', '(value).fi|eld', '2.fi|eld', '123value.fi|eld', '2.0|;', 'value.|.field', 'ordinary|',
        '// value.fi|eld', '/* value.fi|eld */', '"val.value.fi|eld"',
        'value. /* comment | */', '#define M value.fi|eld',
        '#define M \\\r\n value.fi|eld', 'value../* no */|', 'true.fi|eld',
    ]) assert.equal(member(source), undefined, source);
});

test('retains the qualifier span and function name offset of returned member paths', () => {
    const source = 'return ::scope::get().outer.fi|eld;';
    const start = 100 + source.indexOf('fi|');
    assert.deepEqual(member(source), {receiver: 'get', receiverOffset: 100 + source.indexOf('get'),
        receiverStart: 100 + source.indexOf('::'), receiverCall: true, parents: [{name: 'outer', indices: 0}],
        prefix: 'fi', start, end: start + 5});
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
        'payload.inner /* comment */ .fi|eld', 'get()[i].fi|eld', 'get(a[0).fi|eld',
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
    assert.deepEqual(result.map(({fields}) => fields), [
        [field('position', 'float4'), field('bases', 'float3x3[2]'), field('other', 'float3x3[COUNT][3]'),
            field('sampleValue', 'vector<float,4>'), field('second', 'vector<float,4>')],
        [field('enabled', 'half')],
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
    assert.equal(structures[0].hasMethods, true);
    assert.deepEqual(hlslStructs({text: source, offset: 0}, 'Value[]'), []);
});

test('enumerates full top-level struct declarations and exact UTF-16 spans', () => {
    const declarations = ['struct Vertex { float position; };', 'struct Pixel\r\n{ float depth; } ;'];
    const text = '// 🎨\r\n' + declarations.join('\r\n') +
        '\r\nstruct Forward;\r\nstruct Child : Vertex { float other; };\r\n' +
        'namespace Nested { struct Inner { float ignored; }; }';
    const offset = 37;
    const segment = {offset, text};
    const result = hlslStructs(segment);
    assert.deepEqual(result.map(({type}) => type), ['Vertex', 'Pixel']);
    assert.deepEqual(result.map(({start, end}) => text.slice(start - offset, end - offset)), declarations);
    assert.equal(result[0].start, offset + text.indexOf(declarations[0]));
    assert.deepEqual(hlslStructs(segment, 'Pixel'), [result[1]]);
});

test('indexes explicit member sites once per segment, retaining unresolved receivers', () => {
    const lines = [
        '// 🎨 value.field',
        '#define FIELD value.field \\',
        '         + ptr->field',
        'const string text = "value.field";',
        '/* value.field */',
        'float field = 0;',
        'float shortLiteral = 1.e2;',
        'float x = payload.layers[i].field;',
        'float y = elements[indices[ix]].field;',
        'float z = build().field;',
        'float p = ptr->field;',
        'float w = nested->child.field;',
        'value.field();',
        'value /* comment */ . field;',
        'value.otherField;',
    ];
    const text = lines.join('\r\n');
    const offset = 200;
    const sites = hlslMemberSites({text, offset}, 'field');
    assert.equal(sites.length, 7);
    assert.deepEqual(sites.map(({start, end}) => text.slice(start - offset, end - offset)), Array(7).fill('field'));
    assert.deepEqual(sites.map(({start}) => start), lines.slice(7, 14).map(line =>
        offset + text.indexOf(line) + line.indexOf('field')));
    assert.deepEqual(sites.map(({access}) => access?.receiver), ['payload', 'elements',
        'build', undefined, undefined, undefined, undefined]);
    assert.deepEqual(sites[0].access.parents, [{name: 'layers', indices: 1}]);
    assert.equal(sites[1].access.receiverIndices, 1);
    assert.equal(sites[2].access.receiverCall, true);
    assert.equal(sites[0].access.prefix, 'field');
    assert.deepEqual(hlslMemberSites({text, offset}, 'e2'), []);
});

test('parses bounded, direct call receivers and keeps nested member suffix offsets', () => {
    const source = '// 🎨\r\nreturn get().row[i].po|sition;';
    const base = 70;
    const start = base + source.indexOf('po|');
    assert.deepEqual(member(source, base), {
        receiver: 'get', receiverOffset: base + source.indexOf('get'), receiverCall: true,
        parents: [{name:'row', indices:1}], prefix:'po', start, end:start + 'position'.length,
    });
    assert.deepEqual(member('get().|)'), {
        receiver: 'get', receiverOffset: 100, receiverCall: true, prefix:'', start:106, end:106,
    });
    const callWithNestedArguments = member('get(fetch(xs[i]), float3(0,1,2)).fi|eld');
    assert.equal(callWithNestedArguments.receiver, 'get');
    assert.equal(callWithNestedArguments.receiverCall, true);
    assert.equal(member('get(' + 'x'.repeat(1025) + ').fi|eld'), undefined);
});
