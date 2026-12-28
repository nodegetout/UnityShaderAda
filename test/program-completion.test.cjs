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
    assert.ok(!expression.items.has('SHADER_API_VULKAN'));
    assert.equal(expression.useKeywords, true);
});

test('completes Unity compiler macros in conditions using the shared environment catalog', () => {
    function complete(line, variant) {
        const source = '#define SHADER_API_METAL 1\n' + line;
        return new Map(programCompletion(source, [{text: source, offset: 0}], source.length, variant)
            .items.map(item => [item.name, item.detail]));
    }
    for (const directive of ['#if defined(', '#elif defined(', '#ifdef ', '#ifndef ']) {
        const names = complete(directive + 'SHADER_API_');
        assert.equal(names.get('SHADER_API_METAL'), 'HLSL macro');
        assert.equal(names.get('SHADER_API_VULKAN'), 'Unity compiler macro');
        assert.equal(names.get('SHADER_STAGE_COMPUTE'), 'Unity compiler macro');
        assert.equal(names.get('SHADER_API_MOBILE'), 'Unity compiler macro');
        assert.equal(names.get('UNITY_VERSION'), 'Unity compiler macro');
        assert.ok(!names.has('SHADER_API_TYPO'));
    }
    const metal = {keywords: [], macros: new Map([['SHADER_API_METAL', '1']])};
    assert.equal(complete('#if SHADER_API_', metal).get('SHADER_API_VULKAN'), 'Unity compiler macro');
    assert.ok(!complete('#undef SHADER_API_').has('SHADER_API_VULKAN'));
    assert.ok(!complete('float x = SHADER_API_').has('SHADER_API_VULKAN'));
});
