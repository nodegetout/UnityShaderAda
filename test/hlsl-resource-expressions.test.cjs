const assert = require('node:assert/strict');
const {test} = require('node:test');
const {activeHlslIndexSite, hlslEditorExpressionReader, hlslExpressionMemberAccess} = require('../out/hlslEditorExpressions');

function fixture(expressions) {
    const active = {offset: 139, uri: 'file:///Assets/Resources.hlsl', text: [
        '// 🎨 CRLF and UTF-16 offsets',
        'struct Payload { float2 value; };',
        'Texture2D<float4> image;',
        'SamplerState linearSampler;',
        'SamplerComparisonState compareSampler;',
        'StructuredBuffer<Payload> data;',
        'RWStructuredBuffer<Payload> rw;',
        'void Probe() {',
        ...expressions.map(expression => '    ' + expression + ';'),
        '}'
    ].join('\r\n')};
    const issues = [];
    const resolveType = (source, _offset, type) => {
        if (source.uri !== active.uri || type !== 'Payload') return;
        return {type, declaration: {uri: active.uri, name: type, start: active.offset + active.text.indexOf('Payload')}};
    };
    const reader = hlslEditorExpressionReader([active], active, [active], new Set(),
        resolveType, undefined, issue => issues.push(issue));
    return {
        active, issues,
        read(expression) {
            const match = active.text.indexOf('\r\n    ' + expression + ';');
            assert.ok(match >= 0, expression);
            const start = active.offset + match + '\r\n    '.length;
            return reader.read(start, start + expression.length);
        }
    };
}

test('infers Texture2D sample and load results for native-proven coordinate conversions', () => {
    const expressions = [
        'image.Sample(linearSampler, 0.5f)', 'image.Sample(linearSampler, float3(0.5f, 0.4f, 0.3f))',
        'image.Load(float3(1, 2, 0))', 'image.Load(0)'
    ];
    const input = fixture(expressions);
    for (const expression of expressions) {
        const result = input.read(expression);
        assert.equal(result?.type?.type, 'float4', expression);
        assert.equal(result.invalid, false, expression);
    }
    assert.deepEqual(input.issues, []);
});

test('reports known-bad resource method arguments while keeping unresolved operands conservative', () => {
    const bad = [
        'image.Sample(linearSampler, float1(0.5f))',
        'image.Sample(compareSampler, float2(0.5f, 0.5f))',
        'image.Load(int2(1, 2))'
    ];
    const unknown = 'image.Sample(linearSampler, UnknownCoords)';
    const input = fixture([...bad, unknown]);
    for (const expression of bad) {
        const before = input.issues.length;
        assert.equal(input.read(expression)?.invalid, true, expression);
        assert.deepEqual(input.issues.slice(before).map(issue => issue.code), ['hlsl-resource-arguments'], expression);
    }
    const before = input.issues.length;
    assert.ok(!input.read(unknown)?.invalid);
    assert.equal(input.issues.length, before);
});

test('infers structured elements for scalar indices and reports vector indices and unknown fields', () => {
    const good = ['data[0.75f].value', 'rw[0.75f].value'];
    const bad = ['data[int2(0, 1)]', 'rw[int2(0, 1)]', 'data[0].missing'];
    const input = fixture([...good, ...bad]);
    for (const expression of good) assert.equal(input.read(expression)?.type?.type, 'float2', expression);
    for (const expression of bad) assert.equal(input.read(expression)?.invalid, true, expression);
    assert.deepEqual(input.issues.map(issue => [
        issue.code, input.active.text.slice(issue.start - input.active.offset, issue.end - input.active.offset)
    ]), [['hlsl-invalid-index', 'int2(0, 1)'], ['hlsl-invalid-index', 'int2(0, 1)'], ['hlsl-unknown-member', 'missing']]);

    const whole = good[0];
    const start = input.active.offset + input.active.text.indexOf(whole);
    const lastDot = start + whole.lastIndexOf('.');
    const access = hlslExpressionMemberAccess(input.active, lastDot + '.va'.length);
    assert.deepEqual(access, {receiverStart: start, receiverEnd: lastDot, prefix: 'va',
        start: lastDot + 1, end: start + whole.length});
});

test('finds active resource brackets in physical UTF-16 coordinates and ignores nested calls and comment decoys', () => {
    const text = ['// 🎨 offsets', 'void Run() {',
        '    float2 v = 1 + data[0.75f].value;',
        '    float2 w = data[Offset(0)].value;',
        '    // data[0',
        '}'].join('\r\n');
    const offset = 250;
    const segment = {text, offset};
    const start = offset + text.indexOf('data[0.75f]');
    assert.deepEqual(activeHlslIndexSite(segment, start + 'data[0.'.length), {
        receiverStart: start, receiverEnd: start + 'data'.length, opening: start + 'data'.length
    });
    const nested = offset + text.indexOf('Offset(0)') + 'Offset('.length;
    assert.equal(activeHlslIndexSite(segment, nested), undefined);
    const commented = offset + text.indexOf('// data[0') + '// data[0'.length;
    assert.equal(activeHlslIndexSite(segment, commented), undefined);
});
