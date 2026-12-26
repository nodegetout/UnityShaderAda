const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderTemplate} = require('../out/shaderTemplates');

test('produces pipeline-specific templates with safe names and defined entry points', () => {
    const name = 'Examples/测试 Shader';
    for (const [kind, tag, include, transform] of [
        ['builtin-unlit', null, 'UnityCG.cginc', 'UnityObjectToClipPos'],
        ['urp-unlit', 'UniversalPipeline', 'universal/ShaderLibrary/Core.hlsl', 'TransformObjectToHClip'],
        ['hdrp-unlit', 'HDRenderPipeline', 'high-definition/Runtime/ShaderLibrary/ShaderVariables.hlsl',
            'TransformObjectToHClip'],
    ]) {
        const text = shaderTemplate(kind, name);
        assert.ok(text.startsWith('Shader "' + name + '"\n'), kind);
        assert.equal(text.includes('"RenderPipeline"'), tag !== null, kind);
        if (tag) assert.ok(text.includes('"RenderPipeline" = "' + tag + '"'), kind);
        assert.ok(text.includes(include) && text.includes(transform), kind);
        assert.match(text, /#pragma vertex Vert\b[\s\S]+float4 Vert\(/);
        assert.match(text, /#pragma fragment Frag\b[\s\S]+half4 Frag\(/);
        assert.ok(kind === 'builtin-unlit' ? text.includes('ENDCG') : text.includes('ENDHLSL'), kind);
    }

    assert.match(shaderTemplate('builtin-surface', name), /#pragma surface Shade Lambert[\s\S]+void Shade\(/);
    const compute = shaderTemplate('compute', name);
    assert.match(compute, /#pragma kernel WriteIndex[\s\S]+\[numthreads\(1, 1, 1\)\]\nvoid WriteIndex\(/);
    assert.match(compute, /Result\[threadID.x\] = threadID.x;/);
    for (const unsafe of ['', '  ', 'Hidden/"Injection', 'Hidden/Bad\\Name', 'Title\nFallback', 'Control\x00',
        'Hidden//Branch', '../Shader', 'Shader/']) {
        assert.throws(() => shaderTemplate('builtin-unlit', unsafe), /valid shader name/);
    }
});
