const {test} = require('node:test');
const assert = require('node:assert/strict');
const {visibleSourceSymbols} = require('../out/sourceSymbols');
const {visibleSegments} = require('../out/shader');

test('completes declarations in the current Pass and lexical scope', () => {
    const shader = `Shader "Fixture/Scopes" {
    HLSLINCLUDE
    struct SharedType { float hiddenField; };
    typedef float4 SharedVector;
    CBUFFER_START(UnityPerMaterial)
    float4 sharedColor;
    CBUFFER_END
    cbuffer Material : register(b0) { float factor; };
    Texture2D<float4> sourceTexture;
    float sharedFunction(float x) { return x; }
    ENDHLSL
    SubShader {
        Pass {
            HLSLPROGRAM
            float firstPassOnly;
            ENDHLSL
        }
        Pass {
            HLSLPROGRAM
            #pragma vertex main
            // float fakeComment;
            #define FAKE float fakeMacro;
            float secondPassGlobal;
            float main(inout float input : TEXCOORD0) : SV_Target {
                float before, another = sharedFunction(input);
                { float siblingOnly; }
                for (int index = 0; index < 2; ++index) { float loopValue; /*loop*/ }
                for (int otherIndex = 0; otherIndex < 2; ++otherIndex)
                    if (input > 0) { float conditionalLocal; /*single*/ }
                if (input > 0) {
                    float factor; float inner = before;
                    /*here*/
                    float later;
                }
                /*outer*/
                return before;
            }
            float laterFunction(float privateParameter) { return privateParameter; }
            ENDHLSL
        }
    }
}`;
    const at = marker => shader.indexOf(marker);
    const namesAt = (marker, onlyFunctions = false) => {
        const offset = at(marker);
        return new Map(visibleSourceSymbols(visibleSegments(shader, offset, true), offset, onlyFunctions)
            .map(item => [item.name, item]));
    };

    const inner = namesAt('/*here*/');
    for (const name of ['SharedType', 'SharedVector', 'sharedColor', 'factor', 'sourceTexture', 'sharedFunction', 'secondPassGlobal',
        'main', 'laterFunction', 'input', 'before', 'another', 'inner']) assert.ok(inner.has(name), name);
    for (const name of ['firstPassOnly', 'hiddenField', 'siblingOnly', 'later', 'loopValue', 'index', 'otherIndex', 'conditionalLocal',
        'privateParameter', 'fakeComment', 'fakeMacro']) assert.ok(!inner.has(name), name);
    assert.equal(inner.get('input').kind, 'parameter');
    assert.equal(inner.get('SharedType').kind, 'type');
    assert.equal(inner.get('factor').detail, 'float');

    assert.ok(namesAt('/*loop*/').has('index'));
    assert.ok(namesAt('/*loop*/').has('loopValue'));
    assert.ok(namesAt('/*single*/').has('otherIndex'));
    assert.ok(namesAt('/*single*/').has('conditionalLocal'));
    assert.ok(!namesAt('/*outer*/').has('inner'));
    assert.deepEqual([...namesAt('#pragma vertex', true).keys()], ['sharedFunction', 'main', 'laterFunction']);
});
