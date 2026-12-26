const test = require('node:test');
const assert = require('node:assert/strict');
const {missingLocalEntries} = require('../out/entries');
test('diagnostics point at unresolved entry names only in self-contained programs', () => {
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
    assert.deepEqual(missingLocalEntries(shader), [{name:'typo', offset:shader.indexOf('typo')}]);
});
