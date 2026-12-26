const test = require('node:test');
const assert = require('node:assert/strict');
const {visibleSegments, functionOffset} = require('../out/shader');

test('pragma resolves within its pass and inherits only enclosing shared code', () => {
    const shader = `Shader "Pass" {
    SubShader { HLSLINCLUDE
    float shared() { return 0; }
    ENDHLSL
    Pass { HLSLPROGRAM
    #pragma vertex vert
    float4 vert() : SV_POSITION { return shared(); }
    ENDHLSL }
    Pass { HLSLPROGRAM
    // ENDHLSL
    #pragma vertex vert
    float4 vert() : SV_POSITION { return shared(); }
    ENDHLSL } }
    SubShader { HLSLINCLUDE
    float other() { return 1; }
    ENDHLSL } }`;
    for (const directive of shader.matchAll(/#pragma vertex vert/g)) {
        const segments = visibleSegments(shader, directive.index, true);
        assert.equal(functionOffset(segments[0], 'vert'), shader.indexOf('vert()', directive.index));
        assert.equal(functionOffset(segments[1], 'shared'), shader.indexOf('shared()'));
        assert.equal(segments.length, 2);
    }
});
