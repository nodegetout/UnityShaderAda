const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {findComputedPassContexts} = require('../out/computedPassOwners');

const base = path.resolve('fixture', 'Assets');
const full = relative => path.resolve(base, relative);

function shader(passes, shared = []) {
    return [
        'Shader "Fixture/ComputedOwners" {',
        '    HLSLINCLUDE', ...shared, '    ENDHLSL',
        '    SubShader {',
        ...Object.entries(passes).flatMap(([name, lines]) =>
            ['        Pass { Name "' + name + '"', '            HLSLPROGRAM', ...lines, '            ENDHLSL', '        }']),
        '    }',
        '}'
    ].join('\r\n');
}

function workspace(files) {
    const sources = new Map(Object.entries(files).map(([file, text]) => [full(file), text]));
    const shaders = [...sources.keys()].filter(file => file.endsWith('.shader'));
    return async (file, cancelled, options) => findComputedPassContexts(full(file), shaders,
        async file => sources.get(file),
        async (from, specifier) => {
            const candidate = path.resolve(path.dirname(from), specifier);
            return sources.has(candidate) ? candidate : undefined;
        }, cancelled, options);
}

test('discovers a macro include in its owning Pass without adding unrelated or inactive Passes', async () => {
    const discover = workspace({
        'Example.shader': shader({
            Direct: ['#include TARGET_HEADER'],
            Inactive: ['#if 0', '#include TARGET_HEADER', '#endif'],
            Other: ['#define SEPARATE "Separate.hlsl"', '#include SEPARATE'],
            Comment: ['// #include TARGET_HEADER']
        }, ['#define TARGET_HEADER "Shared Dir/Leaf.hlsl"']),
        'Unrelated.shader': shader({
            SameMacroName: ['#define TARGET_HEADER "Separate.hlsl"', '#include TARGET_HEADER']
        }),
        'Shared Dir/Leaf.hlsl': 'float Target() { return 1; }',
        'Separate.hlsl': 'float NotTarget() { return 0; }'
    });
    const contexts = await discover('Shared Dir/Leaf.hlsl');
    assert.deepEqual(contexts.map(pass => [pass.file, pass.passName]), [[full('Example.shader'), 'Direct']]);
    assert.deepEqual(await discover('Absent.hlsl'), []);
});

test('follows a literal bridge to a computed child and resolves transitive paths relative to each header', async () => {
    const discover = workspace({
        'Example.shader': shader({
            LiteralBridge: ['#include "Include/Bridge.hlsl"'],
            ComputedRoot: ['#define BRIDGE "Include/Bridge.hlsl"', '#include BRIDGE'],
            InactiveBridge: ['#include "Include/Inactive.hlsl"'],
            DifferentLeaf: ['#include "Include/Other.hlsl"']
        }),
        'Include/Bridge.hlsl': '#define CHILD "Nested/Child.hlsl"\n#include CHILD\n',
        'Include/Nested/Child.hlsl': '#define FINAL "../Leaf.hlsl"\n#include FINAL\n',
        'Include/Inactive.hlsl': '#define LEAF "Leaf.hlsl"\n#if 0\n#include LEAF\n#endif',
        'Include/Other.hlsl': '#define LEAF "OtherLeaf.hlsl"\n#include LEAF\n',
        'Include/Leaf.hlsl': 'float Target() { return 1; }',
        'Include/OtherLeaf.hlsl': 'float Other() { return 0; }'
    });
    assert.deepEqual((await discover('Include/Leaf.hlsl')).map(pass => pass.passName), ['LiteralBridge', 'ComputedRoot']);
});

test('discovers a Pass requiring two simultaneous keyword selections', async () => {
    const discover = workspace({
        'Example.shader': shader({
            Combined: [
                '#pragma multi_compile _ MODE_A',
                '#pragma shader_feature_local _ MODE_B',
                '#if defined(MODE_A) && defined(MODE_B)',
                '#define TARGET_HEADER "Selected.hlsl"',
                '#else',
                '#define TARGET_HEADER "Fallback.hlsl"',
                '#endif',
                '#include TARGET_HEADER'
            ],
            Impossible: [
                '#pragma multi_compile MODE_A MODE_B',
                '#if defined(MODE_A) && defined(MODE_B)',
                '#define TARGET_HEADER "Selected.hlsl"',
                '#include TARGET_HEADER',
                '#endif'
            ]
        }),
        'Selected.hlsl': 'float Target() { return 1; }',
        'Fallback.hlsl': 'float Fallback() { return 0; }'
    });
    const stored = Object.freeze({});
    const discovered = await discover('Selected.hlsl', undefined, {selections: () => stored});
    assert.deepEqual(discovered.map(pass => pass.passName), ['Combined']);
    assert.deepEqual(stored, {});
    assert.deepEqual((await discover('Fallback.hlsl')).map(pass => pass.passName), ['Combined']);
    assert.deepEqual(await discover('Selected.hlsl', () => true), []);
});
