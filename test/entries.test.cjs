const test = require('node:test');
const assert = require('node:assert/strict');
const {shaderEntries} = require('../out/entries');
test('collects entry pragmas with their offsets and their pass-specific sources', () => {
    const shader = `Shader "Example" { SubShader {
        HLSLINCLUDE
        float4 shared() : SV_POSITION { return 0; }
        ENDHLSL
        Pass { HLSLPROGRAM
        #pragma vertex shared
        #pragma fragment typo
        ENDHLSL }
        Pass { HLSLPROGRAM
        #include "entries.hlsl"
        #pragma vertex fromInclude
        ENDHLSL }
    } }`;
    const entries = shaderEntries(shader);
    assert.deepEqual(entries.map(entry => entry.name), ['shared', 'typo', 'fromInclude']);
    assert.equal(entries[1].offset, shader.indexOf('typo'));
    assert.match(entries[1].visible[1].text, /float4 shared/);
    assert.doesNotMatch(entries[0].visible[0].text, /entries.hlsl/);
    assert.match(entries[2].visible[0].text, /entries.hlsl/);
});
