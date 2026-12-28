const assert = require('node:assert/strict');
const {test} = require('node:test');
const {activeHlslIndexSite, hlslEditorExpressionReader, hlslExpressionMemberAccess} = require('../out/hlslEditorExpressions');
const {hlslResourceIndex, hlslResourceMethod, hlslResourceMethods} = require('../out/hlslResources');

function fixture(expressions) {
    const active = {offset: 139, uri: 'file:///Assets/Resources.hlsl', text: [
        '// 🎨 CRLF and UTF-16 offsets',
        'struct Payload { float2 value; };',
        'Texture2D<float4> image;',
        'Texture1D<float2> strip;',
        'Texture1DArray<uint2> strips;',
        'Texture2DMS<float2, 4> multisampled;',
        'Texture2DMSArray<uint2, 8> multisampledArray;',
        'Texture2DArray<uint2> layers;',
        'TextureCube<float2> cube;',
        'Texture3D<float2> volume;',
        'globallycoherent RWTexture2D<float2> writableImage;',
        'SamplerState linearSampler;',
        'SamplerComparisonState compareSampler;',
        'StructuredBuffer<Payload> data;',
        'RWStructuredBuffer<Payload> rw;',
        'Buffer<float2> buffer;',
        'RWBuffer<uint3> writableBuffer;',
        'ByteAddressBuffer raw;',
        'RWByteAddressBuffer writableRaw;',
        'AppendStructuredBuffer<Payload> toAppend;',
        'ConsumeStructuredBuffer<Payload> toConsume;',
        'void Probe() {',
        '    uint width, height, levels;',
        '    float fwidth;',
        '    float2 pair;',
        '    float2 pairs[2];',
        '    Payload payload;',
        '    const uint fixedWidth = 0;',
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

test('resolves channel Gather, 1D and MSAA sampling, and explicit raw buffer type arguments', () => {
    const positives = {
        'layers.GatherGreen(linearSampler, float3(0, 0, 0), int2(0, 0), int2(1, 0), int2(0, 1), int2(1, 1), width)': 'uint4',
        'cube.GatherCmpRed(compareSampler, float3(1, 0, 0), 0.5, width)': 'float4',
        'strip.SampleLevel(linearSampler, 0.5, 0, 0, width)': 'float2',
        'strips.SampleGrad(linearSampler, float2(0.5, 0), 0.25, 0.5)': 'uint2',
        'strips.Load(int3(0, 0, 0), 0)': 'uint2',
        'multisampled.GetSamplePosition(2)': 'float2',
        'multisampledArray.GetDimensions(width, height, levels, fwidth)': 'void',
        'multisampled.Load(int2(0, 0), 2, int2(0, 0), width)': 'float2',
        'multisampledArray.Load(int3(0, 0, 0), 2)': 'uint2',
        'multisampledArray[uint3(0, 0, 0)]': 'uint2',
        'multisampled.sample[2][uint2(0, 0)]': 'float2',
        'raw.Load<float2>(0, width)': 'float2',
        'raw.Load<vector<float,2>>(0).y': 'float',
        'raw.Load<float2[2]>(0)[1].y': 'float',
        'writableRaw.Store<float2[2]>(0, pairs)': 'void',
        'writableRaw.Store(0, pairs)': 'void',
        'writableRaw.Load<Payload>(0).value': 'float2',
        'writableRaw.Store<Payload>(0, payload)': 'void',
        'writableRaw.Store(0, payload)': 'void',
        'writableRaw.Store<float2>(0, raw.Load<float2>(8))': 'void',
        'image.Load(int3(0, 0, 0)).x < width': 'bool'
    };
    const testFixture = fixture(Object.keys(positives));
    for (const [expression, type] of Object.entries(positives))
        assert.equal(testFixture.read(expression)?.type?.type, type, expression);
    assert.deepEqual(testFixture.issues, []);
    assert.ok(!hlslResourceMethods('Texture1DArray').includes('GatherRed'));
    assert.deepEqual(hlslResourceMethods('Texture2DMS<float2,8>'), ['Load', 'GetDimensions', 'GetSamplePosition']);
    assert.deepEqual(hlslResourceMethods('Texture2DMS<vector<float,2>,8>'), ['Load', 'GetDimensions', 'GetSamplePosition']);
    assert.equal(hlslResourceMethod({type: 'Texture2DMS<vector<float,2>,8>'}, 'Load').returns.type, 'vector<float,2>');
    assert.equal(hlslResourceMethod({type: 'Texture2DMS<float2,SampleCount>'}, 'Load').returns.type, 'float2');
    assert.equal(hlslResourceMethod({type: 'Texture2DMS<vector<float,2>>'}, 'Load').returns.type, 'vector<float,2>');
});

test('rejects incompatible extra resource arguments and retains exact expression spans', () => {
    const negatives = [
        ['layers.GatherGreen(linearSampler, float3(0, 0, 0), int2(0, 0), int2(1, 1))', 'hlsl-resource-arguments', 'int2(1, 1)'],
        ['multisampledArray.Load(int2(0, 0), 2)', 'hlsl-resource-arguments', 'int2(0, 0)'],
        ['multisampled.Load(int2(0, 0), 2, int2(0, 0), 0u)', 'hlsl-resource-arguments', '0u'],
        ['multisampled.sample[uint2(0, 0)][uint2(0, 0)]', 'hlsl-invalid-index', 'uint2(0, 0)'],
        ['multisampledArray.sample[0][uint2(0, 0)]', 'hlsl-invalid-index', 'uint2(0, 0)'],
        ['raw.Load<float2>(0, 0u)', 'hlsl-resource-arguments', '0u'],
        ['writableRaw.Store<Payload>(0, pair)', 'hlsl-resource-arguments', 'pair']
    ];
    const testFixture = fixture(negatives.map(([expression]) => expression));
    for (const [expression, code, span = expression] of negatives) {
        assert.equal(testFixture.read(expression)?.invalid, true, expression);
        const issue = testFixture.issues.at(-1);
        assert.equal(issue.code, code, expression);
        assert.equal(testFixture.active.text.slice(issue.start - testFixture.active.offset, issue.end - testFixture.active.offset), span);
    }
});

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

test('resolves resource-specific return types and exposes only applicable methods', () => {
    const expressions = {
        'layers.SampleBias(linearSampler, float3(0, 0, 0), 0.5)': 'uint2',
        'image.SampleCmp(compareSampler, float2(0, 0), 0.5)': 'float',
        'layers.Gather(linearSampler, float3(0, 0, 0))': 'uint4',
        'cube.Gather(linearSampler, float3(1, 0, 0), width)': 'float4',
        'volume.SampleGrad(linearSampler, float3(0, 0, 0), float3(1, 0, 0), float3(0, 1, 0))': 'float2',
        'volume.Load(int4(0, 0, 0, 0), int3(0, 0, 0))': 'float2',
        'image.GetDimensions(width, height)': 'void',
        'image.GetDimensions(width, fwidth)': 'void',
        'image.GetDimensions(0, fwidth, height, levels)': 'void',
        'writableImage[uint2(0, 0)]': 'float2',
        'writableImage.Load(int3(0, 0, 0))': 'float2',
        'buffer.Load(0)': 'float2',
        'writableBuffer[0]': 'uint3',
        'data.Load(0).value': 'float2',
        'raw.Load3(0)': 'uint3',
        'writableRaw.Store2(0, uint2(1, 2))': 'void',
        'writableRaw.InterlockedAdd(0, 1u, width)': 'void',
        'toAppend.Append(data[0])': 'void',
        'toConsume.Consume().value': 'float2'
    };
    const fixtureRead = fixture(Object.keys(expressions));
    for (const [expression, type] of Object.entries(expressions)) {
        const result = fixtureRead.read(expression);
        assert.equal(result?.type?.type, type, expression);
        assert.equal(result.invalid, false, expression);
    }
    assert.deepEqual(fixtureRead.issues, []);
    assert.deepEqual(hlslResourceMethods('RWTexture2D<float2>').sort(), ['GetDimensions', 'Load']);
    assert.deepEqual(hlslResourceMethods('AppendStructuredBuffer<Payload>').sort(), ['Append', 'GetDimensions']);
    assert.ok(!hlslResourceMethods('TextureCube<float2>').includes('Load'));
    assert.ok(!hlslResourceMethods('Texture3D<float2>').includes('Gather'));
    assert.equal(hlslResourceMethod({type: 'TextureCube<float2>'}, 'Gather').overloads[1][2].output, true);
    assert.deepEqual(hlslResourceMethod({type: 'Texture2D'}, 'GetDimensions').overloads.map(parameters => parameters.length),
        [2, 2, 4, 4]);
    assert.equal(hlslResourceIndex('StructuredBuffer<Payload>').writable, false);
    assert.equal(hlslResourceIndex('RWStructuredBuffer<Payload>').writable, true);
    assert.equal(hlslResourceIndex('ByteAddressBuffer'), undefined);
});

test('diagnoses the resource selector, argument, or result component rejected by Unity', () => {
    const expressions = [
        ['image.SampleCmp(linearSampler, float2(0, 0), 0.5)', 'hlsl-resource-arguments', 'linearSampler'],
        ['image.SampleCmp(compareSampler, float2(0, 0), 0.5).y', 'hlsl-invalid-swizzle', 'y'],
        ['layers.Gather(linearSampler, float2(0, 0))', 'hlsl-resource-arguments', 'float2(0, 0)'],
        ['cube.Gather(linearSampler, float3(1, 0, 0), int2(0, 0))', 'hlsl-resource-arguments', 'int2(0, 0)'],
        ['cube.Load(int4(0, 0, 0, 0))', 'hlsl-unknown-member', 'Load'],
        ['volume.SampleCmp(compareSampler, float3(0, 0, 0), 0.5)', 'hlsl-unknown-member', 'SampleCmp'],
        ['image.GetDimensions(width, height, levels)', 'hlsl-resource-arguments', 'image.GetDimensions(width, height, levels)'],
        ['image.GetDimensions(width + 1, height)', 'hlsl-resource-arguments', 'width + 1'],
        ['image.GetDimensions(fixedWidth, height)', 'hlsl-resource-arguments', 'fixedWidth'],
        ['image.GetDimensions(pair, height)', 'hlsl-resource-arguments', 'pair'],
        ['image.GetDimensions(width, height).x', 'hlsl-unknown-member', 'x'],
        ['writableImage[0]', 'hlsl-invalid-index', '0'],
        ['writableImage[uint3(0, 0, 0)]', 'hlsl-invalid-index', 'uint3(0, 0, 0)'],
        ['buffer[int2(0, 0)]', 'hlsl-invalid-index', 'int2(0, 0)'],
        ['raw[0]', 'hlsl-invalid-index', '0'],
        ['toAppend.Append(float2(1, 2))', 'hlsl-resource-arguments', 'float2(1, 2)'],
        ['toConsume.Consume().missing', 'hlsl-unknown-member', 'missing'],
        ['raw.Load2(0).z', 'hlsl-invalid-swizzle', 'z'],
        ['writableRaw.Store4(0, uint2(1, 2))', 'hlsl-resource-arguments', 'uint2(1, 2)']
    ];
    const fixtureRead = fixture(expressions.map(([expression]) => expression));
    for (const [expression, code, token] of expressions) {
        const before = fixtureRead.issues.length;
        assert.equal(fixtureRead.read(expression)?.invalid, true, expression);
        const found = fixtureRead.issues.slice(before).map(issue => [
            issue.code, fixtureRead.active.text.slice(issue.start - fixtureRead.active.offset, issue.end - fixtureRead.active.offset)
        ]);
        assert.deepEqual(found, [[code, token]], expression);
    }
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
