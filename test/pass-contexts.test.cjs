const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { findPassContexts, shaderPasses } = require('../out/passContexts');

test('discovers direct, inherited and nested include contexts without leaking into another pass', async () => {
    const root = path.resolve('fixtures');
    const file = name => path.join(root, name);
    const shader = `Shader "Demo/Alpha" {
    HLSLINCLUDE
    #include "bridge.hlsl"
    ENDHLSL
    SubShader {
        Pass {
            Name "Forward"
            HLSLPROGRAM
            #define FIRST 1
            ENDHLSL
        }
        Pass {
            Name "Forward"
            HLSLPROGRAM
            #include_with_pragmas <lib/shared.hlsl>
            ENDHLSL
        }
        Pass {
            CGPROGRAM
            // #include "lib/shared.hlsl"
            ENDCG
        }
    }
}`;
    const files = new Map([
        [file('Alpha.shader'), shader],
        [file('Zeta.shader'), 'Shader "Demo/Zeta" { SubShader { Pass { HLSLPROGRAM\n#include "lib/shared.hlsl"\nENDHLSL } } }'],
        [file('bridge.hlsl'), '#include "loop.hlsl"'],
        [file('loop.hlsl'), '#include "bridge.hlsl"\n/* #include "ghost.hlsl" */\n#include "lib/shared.hlsl"'],
        [file('lib/shared.hlsl'), 'float shared() { return 0; }'],
        [file('ghost.hlsl'), ''],
    ]);
    const reads = new Map();
    const read = async name => {
        reads.set(name, (reads.get(name) ?? 0) + 1);
        return files.get(name);
    };
    const resolve = async (from, name) => {
        const target = path.resolve(path.dirname(from), name);
        return files.has(target) ? target : undefined;
    };
    const shaders = [file('Zeta.shader'), file('Alpha.shader'), file('Alpha.shader')];
    const contexts = await findPassContexts(file('lib/shared.hlsl'), shaders, read, resolve);
    assert.deepEqual(contexts.map(context => path.basename(context.file)), ['Alpha.shader', 'Alpha.shader', 'Zeta.shader']);
    assert.match(contexts[0].label, /Demo\/Alpha · Forward \(Alpha\.shader:\d+\)/);
    assert.notEqual(contexts[0].id, contexts[1].id);
    assert.notEqual(contexts[0].label, contexts[1].label);
    assert.equal(contexts[0].offset, shader.indexOf('HLSLPROGRAM'));
    assert.match(contexts[0].segments[0].text, /#define FIRST/);
    assert.match(contexts[0].segments[1].text, /#include "bridge.hlsl"/);
    const shifted = shaderPasses(file('Alpha.shader'), '// unsaved edit before Shader\n' + shader);
    assert.deepEqual(shifted.slice(0, 2).map(pass => pass.id), contexts.slice(0, 2).map(pass => pass.id));
    assert.ok(shifted[0].offset > contexts[0].offset);
    assert.equal(reads.get(file('bridge.hlsl')), 1);
    assert.equal(shaderPasses(file('Alpha.shader'), shader).length, 3);
    assert.deepEqual(await findPassContexts(file('ghost.hlsl'), shaders, read, resolve), []);
    assert.deepEqual(await findPassContexts(file('lib/shared.hlsl'), shaders, read, resolve, () => true), []);
});
