const {test} = require('node:test');
const assert = require('node:assert/strict');
const {activeHlslCall, hlslSignatures} = require('../out/hlslSignatures');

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
