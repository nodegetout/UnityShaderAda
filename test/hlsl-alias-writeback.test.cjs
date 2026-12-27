const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');
const {hlslSignatures} = require('../out/hlslSignatures');
const {bestHlslOverloads} = require('../out/hlslOverloadResolution');

function fixture(definitions, body, prefix = []) {
    const base = path.resolve('fixture', 'Assets');
    const file = name => path.join(base, name);
    const root = file('Alias.compute');
    const header = file('Shared.hlsl');
    const source = ['// 🎨 absolute UTF-16 offsets', ...prefix, '#include "Shared.hlsl"', ...body].join('\r\n');
    const headerText = ['// 🎨 aliases', ...definitions].join('\r\n');
    const files = new Map([[root, source], [header, headerText]]);
    return {
        header, headerText, source,
        async lookup(marker, name) {
            const offset = source.indexOf(marker);
            assert.ok(offset >= 0, marker);
            const selection = hlslFunctionSelection({offset: 0, text: source}, offset + marker.indexOf(name) + 1);
            assert.ok(selection, marker);
            return indexHlslFunction(selection, root, {
                programs: hlslPrograms(root, source), includeCandidates: true, editorIncludes: false,
                async read(name) {
                    const text = files.get(name);
                    return text === undefined ? undefined : {file: name, text, version: 1};
                },
                async resolve(from, specifier) {
                    const target = path.resolve(path.dirname(from), specifier);
                    return files.has(target) ? target : undefined;
                },
                cancelled: () => false
            });
        }
    };
}

test('binds namespace typedef chains from includes while retaining physical declaration names and spelling', async () => {
    const work = fixture([
        'namespace Types { typedef vector<float, 2> Lane; typedef Lane VectorAlias; }',
        'namespace Other { typedef uint Lane; }',
        'namespace Tone {',
        'float Shade(::Types::VectorAlias x) { return x.x; }',
        'float Shade(Other::Lane x) { return x; }',
        '}'
    ], [
        'float Read(float2 vectorValue, uint unsignedValue) {',
        '    return Tone::Shade(vectorValue) + Tone::Shade(unsignedValue);',
        '}'
    ]);
    for (const [call, declaration] of [
        ['Shade(vectorValue)', 'Shade(::Types::VectorAlias x)'],
        ['Shade(unsignedValue)', 'Shade(Other::Lane x)']
    ]) {
        const result = await work.lookup(call, 'Shade');
        assert.equal(result.ambiguous, false, call);
        assert.equal(result.active.source.file, work.header);
        assert.equal(result.active.token.start, work.headerText.indexOf(declaration));
    }
    const label = hlslSignatures([{offset: 0, text: work.headerText}], 'Shade', work.headerText.indexOf('Shade(::Types'));
    assert.ok(label.some(signature => signature.label.includes('::Types::VectorAlias x')));
});

test('distinguishes generic matrix shape from vector or scalar aliases', async () => {
    const work = fixture([
        'namespace Types { typedef matrix<float, 2, 3> Grid; typedef vector<float, 3> Row; }',
        'namespace Tone {',
        'float Measure(Types::Grid x) { return x[0][0]; }',
        'float Measure(Types::Row x) { return x.x; }',
        '}'
    ], [
        'float Read(float2x3 grid, float3 row) { return Tone::Measure(grid) + Tone::Measure(row); }'
    ]);
    for (const [call, spelling] of [['Measure(grid)', 'Measure(Types::Grid'], ['Measure(row)', 'Measure(Types::Row']]) {
        const indexed = await work.lookup(call, 'Measure');
        assert.equal(indexed.active.token.start, work.headerText.indexOf(spelling), call);
    }
});

test('does not assume an alias declared too late or obscured by preprocessor state is transparent', async () => {
    const cases = [
        ['Late alias', ['namespace Tone { float Shade(Alias x) { return 1; } }', 'typedef float2 Alias;']],
        ['Conditional alias', [
            '#if SHADER_API_METAL', 'typedef float2 Alias;', '#else', 'typedef uint Alias;', '#endif',
            'namespace Tone { float Shade(Alias x) { return 1; } }'
        ]],
        ['Macro type lookalike', ['#define Alias float2', 'namespace Tone { float Shade(Alias x) { return 1; } }']]
    ];
    for (const [reason, declarations] of cases) {
        const work = fixture([...declarations, 'namespace Tone { float Shade(float2 x) { return 2; } }'],
            ['float Read(float2 input) { return Tone::Shade(input); }']);
        const indexed = await work.lookup('Shade(input)', 'Shade');
        assert.ok(!indexed || indexed.ambiguous || !indexed.active || !indexed.safe, reason);
    }
});

function candidate(name, type, qualifier = 'in') {
    return {name, parameters: [{type, qualifier, hasDefault: false}]};
}

test('ranks same-shape writable numeric conversions without permitting shape-changing writeback', () => {
    for (const qualifier of ['out', 'inout']) {
        const integer = candidate('integer', 'uint', qualifier);
        const floating = candidate('floating', 'float', qualifier);
        for (const candidates of [[integer, floating], [floating, integer]])
            assert.deepEqual(bestHlslOverloads(candidates, ['int'], false, ['int']), [integer]);
        const exact = candidate('exact', 'int', qualifier);
        assert.deepEqual(bestHlslOverloads([floating, integer, exact], ['int'], false, ['int']), [exact]);
        const vector = candidate('vector', 'uint2', qualifier);
        assert.deepEqual(bestHlslOverloads([vector], ['int2'], false, ['int2']), [vector]);
        assert.deepEqual(bestHlslOverloads([vector], ['int4'], false, ['int4']), []);
    }
    const exactInput = candidate('input', 'uint');
    const convertedOutput = candidate('output', 'float', 'out');
    assert.deepEqual(bestHlslOverloads([convertedOutput, exactInput], ['uint'], false, ['uint']), [exactInput]);
    const output = candidate('output', 'uint', 'out');
    const input = candidate('input', 'float');
    assert.deepEqual(bestHlslOverloads([input, output], ['int'], false, ['int']), [output]);
    assert.deepEqual(bestHlslOverloads([input, output], ['int'], false, [undefined]), [input, output]);
});

test('binds qualified alias constructors, casts and local typedef shadows', async () => {
    const work = fixture([
        'namespace Types { typedef float2 Value; }',
        'typedef float2 LocalValue;',
        'namespace Tone {',
        'float Shade(float2 value) { return value.x; }',
        'float Shade(uint value) { return value; }',
        '}'
    ], [
        'float Read(float2 original) {',
        '    float a = Tone::Shade(Types::Value(1, 2));',
        '    float b = Tone::Shade((Types::Value)original);',
        '    typedef uint LocalValue;',
        '    LocalValue inner = 1u;',
        '    return a + b + Tone::Shade(inner);',
        '}'
    ]);
    for (const [call, type] of [
        ['Shade(Types::Value(1, 2))', 'float2'], ['Shade((Types::Value)original)', 'float2'], ['Shade(inner)', 'uint']
    ]) {
        const result = await work.lookup(call, 'Shade');
        assert.equal(result.active.token.parameters[0].type, type, call);
    }
});

test('preserves numeric array extent and leaves equivalent or structurally ambiguous signatures unbound', async () => {
    const work = fixture([
        'typedef float Pair[2];',
        'namespace Tone {',
        'float Shade(Pair values) { return values[0]; }',
        'float Shade(float values[3]) { return values[0]; }',
        '}'
    ], ['float Read() { Pair pair = {1, 2}; return Tone::Shade(pair); }']);
    const match = await work.lookup('Shade(pair)', 'Shade');
    assert.equal(match.active.token.parameters[0].type, 'Pair');
    for (const [definitions, body] of [
        [['typedef float2 Alias;', 'namespace Tone { float Shade(Alias v) { return 1; } float Shade(float2 v) { return 2; } }'],
            'float Read(float2 value) { return Tone::Shade(value); }'],
        [['struct First { float x; };', 'struct Second { float x; };',
            'namespace Tone { float Shade(First v) { return 1; } float Shade(Second v) { return 2; } }'],
        'float Read(First value) { return Tone::Shade(value); }']
    ]) {
        const ambiguous = await fixture(definitions, [body]).lookup('Shade(value)', 'Shade');
        assert.ok(ambiguous.ambiguous || !ambiguous.active);
    }
});
