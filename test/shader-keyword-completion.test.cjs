const assert = require('node:assert/strict');
const {test} = require('node:test');
const {declaredShaderKeywords} = require('../out/shaderKeywordCompletion');

test('collects explicit variant names across shared and active programs, outside conditionals', () => {
    const shared = [
        '# pragma shader_feature_local_vertex _ SHARED_ON ' + '\\',
        '    SECOND_ON',
        '/* #pragma multi_compile FAKE */',
        '#pragma multi_compile_instancing',
        '#pragma shader_feature_local __ SHARED_ON'
    ].join('\r\n');
    const active = [
        '// #pragma shader_feature COMMENT ' + '\\',
        '#pragma multi_compile ALSO_COMMENT',
        '#if FIRST',
        '#ifdef NESTED',
        '#pragma multi_compile_local_fragment _ HIDDEN',
        '#endif',
        '#else',
        '#pragma shader_feature OTHER_HIDDEN',
        '#endif',
        'const char* name = "#pragma shader_feature QUOTED";',
        '#pragma multi_compile "QUOTED" INVALID',
        '#pragma multi_compile_fragment _ SHARED_ON PASS_ONLY',
        '#pragma multi_compile_fwdbase',
        '#define NOT_A_VARIANT 1'
    ].join('\n');
    assert.deepEqual(declaredShaderKeywords([shared, active]),
        ['SHARED_ON', 'SECOND_ON', 'PASS_ONLY']);
    assert.deepEqual(declaredShaderKeywords([]), []);
});
