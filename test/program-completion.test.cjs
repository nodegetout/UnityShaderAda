const {test} = require('node:test');
const assert = require('node:assert/strict');
const {visibleSegments} = require('../out/shader');
const {programCompletion} = require('../out/programCompletion');

test('offers only program-local and inherited candidates with the right syntactic context', () => {
    const shader = `Shader "Fixture/Completion" {
    SubShader {
        CGINCLUDE
        #define SUB_MACRO(x) (x)
        #undef REMOVED
        #pragma shader_feature_local_fragment _ SUB_KEYWORD
        ENDCG
        Pass {
            CGPROGRAM
            #pragma vertex entry
            #define PASS_MACRO 1
            #if defined(SUB_MACRO)
            #define CONDITIONAL 1
            #endif
            #if defined(ACTIVE)
            #endif
            float callMe(float input) { return input; }
            float4 entry() : SV_POSITION {
                float localValue = 1;
                return localValue + PASS_MACRO;
            }
            #define TOO_LATE 1
            ENDCG
        }
        Pass {
            CGPROGRAM
            #define OTHER_PASS 1
            #pragma multi_compile _ OTHER_PASS_KEYWORD
            ENDCG
        }
    }
    HLSLINCLUDE
    #define OTHER_DIALECT 1
    ENDHLSL
    CGINCLUDE
    #define REMOVED 1
    #define ROOT_MACRO 1
    #pragma multi_compile _ ROOT_KEYWORD
    ENDCG
}`;
    const candidates = (marker, prefixLength) => {
        const offset = shader.indexOf(marker) + prefixLength;
        const result = programCompletion(shader, visibleSegments(shader, offset, true), offset);
        return {items: new Map(result.items.map(item => [item.name, item])), useKeywords: result.useLanguageKeywords};
    };
    const pragma = candidates('#pragma vertex entry', '#pragma vertex '.length);
    assert.deepEqual([...pragma.items.keys()], ['callMe', 'entry']);
    assert.equal(pragma.useKeywords, false);

    const condition = candidates('#if defined(ACTIVE)', '#if defined('.length);
    assert.equal(condition.useKeywords, false);
    for (const name of ['ROOT_MACRO', 'SUB_MACRO', 'PASS_MACRO']) assert.equal(condition.items.get(name)?.kind, 'macro', name);
    for (const name of ['ROOT_KEYWORD', 'SUB_KEYWORD']) assert.equal(condition.items.get(name)?.kind, 'keyword', name);
    for (const name of ['REMOVED', 'CONDITIONAL', 'TOO_LATE', 'OTHER_PASS', 'OTHER_PASS_KEYWORD', 'OTHER_DIALECT', 'callMe'])
        assert.ok(!condition.items.has(name), name);

    const expression = candidates('return localValue', 'return '.length);
    assert.equal(expression.items.get('callMe')?.kind, 'function');
    assert.equal(expression.items.get('localValue')?.kind, 'variable');
    assert.equal(expression.items.get('PASS_MACRO')?.kind, 'macro');
    assert.equal(expression.items.get('SUB_KEYWORD')?.kind, 'keyword');
    assert.equal(expression.useKeywords, true);
});
