const assert = require('node:assert/strict');
const { test } = require('node:test');
const { shaderKeywords } = require('../out/shaderCompletion');

test('offers completions for the enclosing ShaderLab or HLSL region only', () => {
    function suggestions(marked) {
        const index = marked.indexOf('|');
        assert.notEqual(index, -1);
        return shaderKeywords(marked.slice(0, index) + marked.slice(index + 1), index);
    }
    const heading = 'Shader "Test" {';
    const subShader = heading + ' SubShader {';
    const pass = subShader + ' Pass {';

    assert.deepEqual(suggestions('|'), ['Shader']);
    assert.ok(suggestions(heading + ' |').includes('Fallback'));
    assert.ok(suggestions(heading + ' Properties { | }').includes('2D'));
    assert.ok(suggestions(subShader + ' |').includes('UsePass'));
    assert.ok(suggestions(pass + ' |').includes('CGPROGRAM'));
    assert.ok(suggestions(subShader + ' |').includes('AlphaToMask'));
    assert.ok(suggestions(pass + ' |').includes('AlphaToMask'));
    assert.ok(!suggestions(pass + ' Stencil { | }').includes('AlphaToMask'));
    assert.equal(suggestions(pass + ' |').includes('UsePass'), false);
    assert.ok(suggestions(pass + ' Stencil { | }').includes('ReadMask'));
    assert.ok(suggestions(subShader + ' Tags { | }').includes('"RenderPipeline"'));
    assert.ok(suggestions(pass + ' Tags { | }').includes('"LightMode"'));
    assert.ok(suggestions(pass + ' HLSLPROGRAM\n#pragma ver|').includes('vertex'));
    assert.ok(suggestions(pass + ' CGPROGRAM\n |').includes('float4'));
    assert.deepEqual(suggestions(pass + ' CGPROGRAM\n // |'), []);
    assert.deepEqual(suggestions(pass + ' Name "forward|'), []);
    assert.deepEqual(suggestions(subShader + ' /* | still comment */'), []);
    assert.ok(suggestions(subShader + ' /* done */ |').includes('UsePass'));
    assert.ok(suggestions(pass + ' }|').includes('UsePass'));
});
