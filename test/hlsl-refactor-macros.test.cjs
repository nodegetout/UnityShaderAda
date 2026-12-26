const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslRefactorMacros} = require('../out/hlslRefactorMacros');

test('collects potential macro collisions through shader and compute include chains', async () => {
    const dependencies = new Map([
        ['/Shader/A.hlsl', '#include_with_pragmas <B.hlsl>\n#if FEATURE\n#define VARIABLE_MACRO 1\n#pragma shader_feature_local_fragment CONDITIONAL_FEATURE\n#endif'],
        ['/Shader/B.hlsl', '#include "A.hlsl"\n#define WRAP(x) (x)']
    ]);
    const read = async file => dependencies.get(file);
    const resolve = async (_file, name) => dependencies.has('/Shader/' + name) ? '/Shader/' + name : undefined;
    const source = {file:'/Shader/Test.compute', text:[
        '#pragma kernel Simulate STEP=2', '#pragma multi_compile _ MODE_ON', '#include \\', ' "A.hlsl"',
        '// #include "not-a-dependency.hlsl"', '/* #define NOT_A_MACRO 1 */'
    ].join('\n')};
    const macros = await hlslRefactorMacros([source], read, resolve, () => false);
    assert.ok(['UNITY_VERSION', 'STEP', 'MODE_ON', 'VARIABLE_MACRO', 'CONDITIONAL_FEATURE', 'WRAP']
        .every(name => macros.has(name)));
    assert.ok(!macros.has('NOT_A_MACRO'));
    for (const text of ['#include NAME', '#include "missing.hlsl"']) {
        assert.equal(await hlslRefactorMacros([{...source, text}], read, resolve, () => false), undefined);
    }
});
