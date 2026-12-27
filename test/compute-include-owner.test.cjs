const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {findComputedPassContexts} = require('../out/computedPassOwners');
const {computeProgramContext} = require('../out/passContexts');
const {unknownMacro} = require('../out/preprocessor');

const root = path.resolve('fixture', 'Assets');
const file = name => path.join(root, name);
const compute = file('Owner.compute');
const graphics = file('Owner.shader');

function project(computeSource, shaderSource) {
    const files = new Map([
        [compute, computeSource],
        [graphics, shaderSource],
        [file('Shared.hlsl'), 'float SelectedValue();'],
        [file('Fallback.hlsl'), 'float FallbackValue();']
    ]);
    return (header, options) => findComputedPassContexts(file(header), [compute, graphics],
        async target => files.get(target), async (from, name) => {
            const target = path.resolve(path.dirname(from), name);
            return files.get(target) === undefined ? undefined : target;
        }, undefined, options);
}

test('finds only kernels that reach the shared header through their literal or computed paths', async () => {
    const source = [
        '#pragma kernel LiteralRoute OWNER_FLAVOR=1',
        '#pragma kernel MacroRoute OWNER_FLAVOR=2',
        '#pragma kernel FallbackRoute OWNER_FLAVOR=3',
        '#if defined(SHADER_STAGE_COMPUTE) && OWNER_FLAVOR == 1',
        '#include "Shared.hlsl"',
        '#elif OWNER_FLAVOR == 2',
        '#define FILE "Shared.hlsl"',
        '#include FILE',
        '#else',
        '#include "Fallback.hlsl"',
        '#endif',
    ].join('\r\n');
    const discover = project(source, [
        'Shader "Test/Graphics" { SubShader { Pass { Name "Forward"',
        'HLSLPROGRAM', '#include "Shared.hlsl"', 'ENDHLSL', '} } }',
    ].join('\n'));
    const contexts = await discover('Shared.hlsl', {environment: () => ({stage: 'vertex'})});
    assert.deepEqual(contexts.map(context => [context.file, context.kernelName ?? context.passName]), [
        [compute, 'LiteralRoute'], [compute, 'MacroRoute'], [graphics, 'Forward'],
    ]);
    assert.deepEqual(contexts.slice(0, 2).map(context => [context.id, context.kernelMacros.get('OWNER_FLAVOR'), context.offset]), [
        [compute + '#compute:LiteralRoute', '1', source.indexOf('LiteralRoute')],
        [compute + '#compute:MacroRoute', '2', source.indexOf('MacroRoute')],
    ]);
    assert.deepEqual((await discover('Fallback.hlsl')).map(context => context.kernelName), ['FallbackRoute']);
    assert.equal(computeProgramContext(compute, source).kernelMacros.get('OWNER_FLAVOR'), unknownMacro);
    assert.equal(computeProgramContext(compute, source, 'MacroRoute').id, contexts[1].id);
});

test('does not add kernels with ambiguous declarations or names hidden by a conditional pragma', async () => {
    const discover = project([
        '#pragma kernel Valid VALUE=1',
        '#pragma kernel Duplicate VALUE=1',
        '#pragma kernel Duplicate VALUE=2',
        '#if OPTIONAL_KERNEL',
        '#pragma kernel Uncertain VALUE=1',
        '#endif',
        '#if VALUE == 1',
        '#include "Shared.hlsl"',
        '#endif',
    ].join('\n'));
    assert.deepEqual((await discover('Shared.hlsl')).map(context => context.kernelName), ['Valid']);
});
