const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslBuiltinAt, hlslIntrinsic, hlslSemantic} = require('../out/hlslBuiltinReference');

test('supplies scoped built-in HLSL references and meaningful overload argument spans', () => {
    const texture = hlslIntrinsic('tex2D');
    assert.equal(texture.kind, 'intrinsic');
    assert.match(texture.url, /^https:\/\/learn\.microsoft\.com\/.*-tex2d$/);
    assert.deepEqual(texture.signatures.map(signature => signature.parameters.length), [2, 4]);
    const gradients = texture.signatures[1];
    assert.deepEqual(gradients.parameters.map(([start, end]) => gradients.label.slice(start, end)),
        ['sampler2D sampler', 'float2 uv', 'float2 gradientX', 'float2 gradientY']);
    for (const [name, arity] of [['dot', 2], ['clamp', 3], ['mul', 2], ['saturate', 1], ['ddx', 1], ['lerp', 3]]) {
        assert.equal(hlslIntrinsic(name).signatures[0].parameters.length, arity);
    }
    assert.equal(hlslIntrinsic('LERP'), undefined);
    assert.equal(hlslIntrinsic('constructor'), undefined);
    assert.equal(hlslSemantic('sv_target3').syntax, 'float4 value : SV_Target3');
    assert.equal(hlslSemantic('texcoord5').syntax, 'float2 value : TEXCOORD5');
    assert.match(hlslSemantic('SV_DispatchThreadID').syntax, /^uint3\b/);
    for (const unsupported of ['SV_Target8', 'SV_DispatchThreadID1', 'CUSTOM0', '__proto__'])
        assert.equal(hlslSemantic(unsupported), undefined);

    const source = [
        '// 🎨 dot(comment) should not be visible',
        '#define OMITTED saturate(hidden)',
        'struct Inputs { float3 position : POSITION; float2 uv[2] : TEXCOORD5; };',
        'float4 Frag(float4 location : SV_Position) : SV_Target3 {',
        '    float x = saturate /* between */ (location.x);',
        '    float y = condition ? other : SV_Position;',
        '    const string label = "clamp(inside, 0, 1)";',
        '    return object.min(x, y) + Ns::lerp(x, y, 0.5);',
        '}',
    ].join('\r\n');
    for (const [marker, name, advance] of [
        ['POSITION;', 'POSITION', 0], ['TEXCOORD5;', 'TEXCOORD5', 0],
        ['SV_Position)', 'SV_Position', 0], ['SV_Target3 {', 'SV_Target3', 0],
        ['saturate /*', 'saturate', 2],
    ]) {
        const start = source.indexOf(marker);
        const item = hlslBuiltinAt(source, start + advance);
        assert.equal(item?.name, name);
        assert.equal(item.start, start);
        assert.equal(source.slice(item.start, item.end), name);
    }
    for (const absent of ['dot(comment)', 'saturate(hidden)', 'SV_Position;', 'clamp(inside', 'min(x', 'lerp(x'])
        assert.equal(hlslBuiltinAt(source, source.indexOf(absent)), undefined, absent);
});
