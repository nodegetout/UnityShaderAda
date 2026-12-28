const {test} = require('node:test');
const assert = require('node:assert/strict');
const {renderStateCompletion} = require('../out/shaderRenderStateCompletion');

test('completes typed ShaderLab render-state operands and respects command, stage and comment boundaries', () => {
    const at = snippet => {
        const fixture = 'Shader "Example/🧪" { SubShader { Pass {\n' + snippet + '\n} } }';
        const offset = fixture.indexOf('|');
        assert.ok(offset >= 0);
        const source = fixture.replace('|', '');
        return {source, result: renderStateCompletion(source, offset)};
    };
    const values = (snippet, desired) => {
        const {result} = at(snippet);
        assert.ok(result, snippet);
        for (const value of desired) assert.ok(result.values.includes(value), snippet + ': ' + value);
        return result.values;
    };
    const {source, result} = at('Blend On|e Zero // retain comment');
    assert.equal(source.slice(result.start, result.end), 'One');
    assert.equal(source.slice(result.end), ' Zero // retain comment\n} } }');
    assert.ok(result.values.includes('SrcAlpha'));
    assert.ok(!result.values.includes('Off') && !result.values.includes('0'));
    assert.deepEqual(values('Blend 2| One Zero', ['7']), ['0', '1', '2', '3', '4', '5', '6', '7']);
    values('Blend |', ['Off', '0', '7', 'SrcAlphaSaturate']);
    const second = values('Blend 2 [Source] |', ['OneMinusDstColor']);
    assert.ok(!second.includes('0') && !second.includes('Off'));
    values('Blend One Zero, |', ['DstAlpha', 'One']);
    values('Blend 3 One Zero, [AlphaSrc] |', ['OneMinusSrcAlpha']);
    values('BlendOp 7 |', ['Min', 'LogicalAnd']);
    const alpha = values('BlendOp Add, |', ['Max', 'Sub']);
    assert.ok(!alpha.includes('LogicalAnd'));
    values('ColorMask |', ['0', 'RGB', 'RGBA']);
    assert.deepEqual(values('ColorMask RG |', ['7']), ['0', '1', '2', '3', '4', '5', '6', '7']);
    values('ZWrite Off ZTest L|Equal', ['Disabled', 'LEqual']);
    values('Cull |', ['Front', 'Back', 'Off']);
    assert.deepEqual(values('ZClip |', ['True']), ['True', 'False']);
    assert.deepEqual(values('AlphaToMask O|ff', ['Off']), ['On', 'Off']);
    values('Stencil { CompBack | }', ['Never', 'Equal']);
    values('Stencil { PassFront | }', ['Keep', 'Replace', 'IncrWrap']);
    values('Stencil { ZFailBack | }', ['DecrWrap']);
    values('Stencil { Fail | }', ['Invert']);

    for (const snippet of ['Cull|', 'Blend One Zero Cul|l', 'Blend Off |', 'ColorMask RGB Cu|', 'Blend One Zero One |',
        'BlendOp LogicalAnd, |', 'Cull [Mode|]', '// Cull |', 'Cull Back // |',
        'Cull /* |*/ Back', 'Tags { "Test" = "Cull |" }', 'CGPROGRAM\nCull |\nENDCG',
        'Material {\nCull |\n}', 'Stencil { Comp Always Pass| }']) assert.equal(at(snippet).result, undefined, snippet);
});
