const {test} = require('node:test');
const assert = require('node:assert/strict');
const {activeHlslCall, hlslSignatures} = require('../out/hlslSignatures');
const {visibleSegments} = require('../out/shader');

test('recognizes HLSL overloads, nested calls and precise argument spans', () => {
    const declaration = `HLSLPROGRAM
    [inline] float4 sample(Texture2D<float4> tex, in float2 uv) : SV_Target { return tex.Load(0); }
    float sample(float u) { return u; }
    float sample(float u);
    float use(float u) { return sample(u); }
    // float sample(float fake);
    ENDHLSL`;
    const result = hlslSignatures([{text: declaration, offset: 0}], 'sample');
    assert.deepEqual(result.map(s => s.label), ['float4 sample(Texture2D<float4> tex, in float2 uv)', 'float sample(float u)']);
    assert.deepEqual(result[0].parameters.map(([start,end]) => result[0].label.slice(start,end)), ['Texture2D<float4> tex','in float2 uv']);
    for (const [expression, expected] of [
        ['sample(get(x, y), /* , */ uv', {name:'sample', argument:1}],
        ['sample(get(x, y', {name:'get', argument:1}],
        ['sample(values[1], vector<float, 4>(0)', {name:'sample', argument:1}],
        ['sample(value, // sample(', undefined],
        ['if (test > x', undefined],
    ]) assert.deepEqual(activeHlslCall(expression,expression.length),expected);
});

test('maps source documentation to the selected definition and preserves argument spans', () => {
    const source = [
        'Shader "Fixture" { SubShader { Pass { HLSLPROGRAM',
        '/// Select the data.',
        '/// @param values All values.',
        '/// @param count Active count.',
        '/// @return Selected value.',
        '[inline]',
        'float readValue(in float values[4], int count) { return values[count]; }',
        'ENDHLSL } } }'
    ].join('\r\n');
    const definition = source.indexOf('readValue');
    const segments = visibleSegments(source, definition, true).map(segment => ({...segment, originalText: source}));
    const [signature] = hlslSignatures(segments, 'readValue', definition);
    assert.deepEqual(signature.documentation, {
        summary: 'Select the data.', returns: 'Selected value.', parameters: ['All values.', 'Active count.']
    });
    assert.deepEqual(signature.parameters.map(([start, end]) => signature.label.slice(start, end)),
        ['in float values[4]', 'int count']);
    assert.equal(hlslSignatures(segments, 'readValue', definition + 1).length, 0);
});

test('keeps documentation for matching prototypes and withholds conflicting descriptions', () => {
    const plain = 'float choose(float input) { return input; }';
    const prototype = '/// @param input Candidate value.\nfloat choose(float input);';
    const conflicting = '/// An unrelated description.\n' + plain;
    const segment = text => ({text, offset: 0, originalText: text});
    const [documented] = hlslSignatures([segment(plain), segment(prototype)], 'choose');
    assert.deepEqual(documented.documentation.parameters, ['Candidate value.']);
    const [ambiguous] = hlslSignatures([segment(plain), segment(prototype), segment(conflicting), segment(prototype)], 'choose');
    assert.equal(ambiguous.label, documented.label);
    assert.equal(ambiguous.documentation, undefined);
});
