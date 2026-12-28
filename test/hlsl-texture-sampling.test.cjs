const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslEditorExpressionReader} = require('../out/hlslEditorExpressions');
const {hlslResourceType, hlslResourceMethod, hlslResourceMethods} = require('../out/hlslResources');

function fixture(expressions) {
    const active = {uri: 'file:///Assets/TextureSampling.hlsl', offset: 143, text: [
        '// 🎨 CRLF and absolute UTF-16 offsets',
        'Texture2D<float2> image;',
        'Texture2DArray untypedArray;',
        'Texture2DArray<float2> arrayImage;',
        'SamplerState linearSample;',
        'SamplerComparisonState compareSample;',
        'struct Custom { float4 SampleGrad(float a) { return a; } };',
        'void Run(Custom custom) {',
        '    uint status;',
        ...expressions.map(expression => '    ' + expression + ';'),
        '}'
    ].join('\r\n')};
    const issues = [];
    const reader = hlslEditorExpressionReader([active], active, [active], new Set(), undefined, undefined,
        issue => issues.push(issue));
    return {
        issues,
        read(expression) {
            const preceding = '\r\n    ';
            const index = active.text.indexOf(preceding + expression + ';');
            assert.notEqual(index, -1, expression);
            const start = active.offset + index + preceding.length;
            return {result: reader.read(start, start + expression.length), start};
        }
    };
}

test('recognizes texture array element typing, resource-specific methods, and texture index width', () => {
    assert.deepEqual(hlslResourceType('Texture2DArray'), {kind: 'Texture2DArray', element: 'float4'});
    assert.deepEqual(hlslResourceType('Texture2DArray<float2>'), {kind: 'Texture2DArray', element: 'float2'});
    assert.deepEqual(new Set(hlslResourceMethods('Texture2DArray<float2>')),
        new Set(['Load', 'Sample', 'SampleLevel', 'SampleGrad', 'SampleBias', 'SampleCmp', 'SampleCmpLevelZero', 'Gather', 'GatherRed',
            'GatherGreen', 'GatherBlue', 'GatherAlpha', 'GatherCmp', 'GatherCmpRed', 'GatherCmpGreen', 'GatherCmpBlue',
            'GatherCmpAlpha', 'GetDimensions']));
    assert.equal(hlslResourceMethod({type: 'StructuredBuffer<float2>'}, 'SampleGrad'), undefined);
    assert.equal(hlslResourceMethod({type: 'Texture2DArray<float2>'}, 'Load').overloads[0][0].type, 'int4');
    assert.deepEqual(hlslResourceMethod({type: 'Texture2DArray<float2>'}, 'SampleGrad').overloads[0]
        .map(parameter => parameter.type), ['SamplerState', 'float3', 'float2', 'float2']);

    for (const type of ['Texture2D<float2>', 'Texture2DArray<float2>']) {
        const level = hlslResourceMethod({type}, 'SampleLevel');
        const grad = hlslResourceMethod({type}, 'SampleGrad');
        assert.deepEqual(level.overloads.map(parameters => parameters.length), [3, 4, 5]);
        assert.deepEqual(level.overloads.at(-1).slice(2).map(parameter => [parameter.type, Boolean(parameter.output)]),
            [['float', false], ['int2', false], ['uint', true]]);
        assert.deepEqual(grad.overloads.map(parameters => parameters.length), [4, 5, 6, 7]);
        assert.deepEqual(grad.overloads.at(-1).slice(4).map(parameter => [parameter.type, Boolean(parameter.output)]),
            [['int2', false], ['float', false], ['uint', true]]);
    }
    const indexed = 'arrayImage[uint3(0, 0, 0)]';
    const scalarIndex = 'arrayImage[0]';
    const input = fixture([indexed, scalarIndex]);
    assert.equal(input.read(indexed).result?.type?.type, 'float2');
    assert.equal(input.read(scalarIndex).result?.invalid, true);
    assert.deepEqual(input.issues.map(issue => issue.code), ['hlsl-invalid-index']);
});

test('reads Texture2D LOD/gradient and Texture2DArray sampling and load results', () => {
    const cases = [
        ['image.SampleLevel(linearSample, float2(0.5f, 0.5f), 0)', 'float2'],
        ['image.SampleGrad(linearSample, float2(0.5f, 0.5f), float2(1, 0), float2(0, 1))', 'float2'],
        ['image.SampleLevel(linearSample, 0.5f, float2(0, 1))', 'float2'],
        ['image.SampleGrad(linearSample, float3(0, 0, 1), 1.0f, float3(0, 1, 2))', 'float2'],
        ['untypedArray.Sample(linearSample, float3(0, 0, 1))', 'float4'],
        ['arrayImage.SampleLevel(linearSample, float3(0, 0, 1), 0)', 'float2'],
        ['arrayImage.SampleGrad(linearSample, float3(0, 0, 1), float2(1, 0), float2(0, 1))', 'float2'],
        ['arrayImage.Sample(linearSample, float4(0, 0, 1, 0))', 'float2'],
        ['arrayImage.SampleLevel(linearSample, 0.0f, 0)', 'float2'],
        ['arrayImage.SampleGrad(linearSample, float3(0, 0, 1), 1.0f, float3(0, 1, 2))', 'float2'],
        ['arrayImage.Load(int4(0, 0, 1, 0))', 'float2'],
        ['arrayImage.Load(int4(0, 0, 1, 0), int2(0, 0), status)', 'float2'],
        ['image.SampleLevel(linearSample, float2(0, 0), 0, int2(0, 0), status)', 'float2'],
        ['arrayImage.SampleLevel(linearSample, float3(0, 0, 1), 0, int2(0, 0), status)', 'float2'],
        ['image.SampleGrad(linearSample, float2(0, 0), 1.0f, 1.0f, int2(0, 0), 0.0f, status)', 'float2'],
        ['arrayImage.SampleGrad(linearSample, float3(0, 0, 1), 1.0f, 1.0f, int2(0, 0), 0.0f, status)', 'float2']
    ];
    const input = fixture(cases.map(([expression]) => expression));
    for (const [expression, type] of cases) {
        const {result} = input.read(expression);
        assert.equal(result?.type?.type, type, expression);
        assert.equal(result.invalid, false, expression);
    }
    assert.deepEqual(input.issues, []);
});

test('reports only known-invalid resource arguments at their actual physical spans', () => {
    const bad = [
        ['image.SampleLevel(compareSample, float2(0, 0), 0)', 'compareSample'],
        ['arrayImage.Sample(linearSample, float2(0, 0))', 'float2(0, 0)'],
        ['arrayImage.SampleLevel(linearSample, float2(0, 1), 0)', 'float2(0, 1)'],
        ['arrayImage.SampleGrad(linearSample, float2(0, 1), float2(1, 0), float2(0, 1))', 'float2(0, 1)'],
        ['arrayImage.SampleGrad(linearSample, float3(0, 0, 1), float1(1), float2(0, 1))', 'float1(1)'],
        ['arrayImage.Load(int3(0, 0, 1))', 'int3(0, 0, 1)'],
        ['arrayImage.Load(int4(0, 0, 1, 0), int2(0, 0), 7u)', '7u']
    ];
    const quiet = ['missing.SampleGrad(compareSample, 0, 0, 0)', 'custom.SampleGrad(0)'];
    const input = fixture([...bad.map(([expression]) => expression), ...quiet]);
    for (const [expression, operand] of bad) {
        const before = input.issues.length;
        const {result, start} = input.read(expression);
        assert.equal(result?.invalid, true, expression);
        assert.equal(input.issues.length, before + 1, expression);
        const issue = input.issues[before];
        const expected = start + expression.indexOf(operand);
        assert.deepEqual([issue.code, issue.start, issue.end], ['hlsl-resource-arguments', expected, expected + operand.length]);
    }
    for (const expression of quiet) assert.ok(!input.read(expression).result?.invalid, expression);
    assert.equal(input.issues.length, bad.length);
});

test('reports calls outside known required and maximum arity at the whole call span', () => {
    const expressions = [
        'image.SampleLevel(linearSample, float2(0, 0))',
        'arrayImage.SampleGrad(linearSample, float3(0, 0, 0), float2(1, 0))',
        'arrayImage.Load(int4(0, 0, 0, 0), int2(0, 0), 0u, 0u)'
    ];
    const input = fixture(expressions);
    for (const expression of expressions) {
        const before = input.issues.length;
        const {result, start} = input.read(expression);
        assert.equal(result?.invalid, true, expression);
        const [issue] = input.issues.slice(before);
        assert.deepEqual([issue.code, issue.start, issue.end],
            ['hlsl-resource-arguments', start, start + expression.length]);
    }
});
