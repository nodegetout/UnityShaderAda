const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {shaderPasses} = require('../out/passContexts');
const {analyzeVariant} = require('../out/variantAnalysis');
const {readPassVariantGroups} = require('../out/variantPragmaIncludes');
const {shaderRendererSupport} = require('../out/shaderRenderer');

const editor = '6000.7.1f1';
const pragma = (text, possible = false) => ({text, ...(possible ? {possible} : {})});
const only = (...renderers) => pragma('#pragma only_renderers ' + renderers.join(' '));
const exclude = (...renderers) => pragma('#pragma exclude_renderers ' + renderers.join(' '));
const possible = ({text}) => pragma(text, true);
const support = (pragmas, api) => shaderRendererSupport(pragmas, api, editor);

test('evaluates renderer lists for the selected API', () => {
    assert.equal(support([only('metal', 'vulkan')]), 'unknown');
    assert.equal(support([], 'metal'), 'allowed');
    assert.equal(support([only('metal', 'vulkan')], 'metal'), 'allowed');
    assert.equal(support([only('metal', 'vulkan')], 'vulkan'), 'allowed');
    assert.equal(support([only('metal', 'vulkan')], 'd3d11'), 'excluded');
    assert.equal(support([exclude('metal', 'vulkan')], 'metal'), 'excluded');
    assert.equal(support([exclude('metal', 'vulkan')], 'd3d11'), 'allowed');
});

test('reports unknown only when a possible renderer pragma could change the answer', () => {
    assert.equal(support([possible(only('vulkan', 'd3d11'))], 'metal'), 'unknown');
    assert.equal(support([possible(only('metal', 'vulkan'))], 'metal'), 'allowed');
    assert.equal(support([possible(exclude('metal', 'vulkan'))], 'metal'), 'unknown');
    assert.equal(support([possible(exclude('vulkan', 'd3d11'))], 'metal'), 'allowed');
    assert.equal(support([only('metal', 'vulkan'), possible(exclude('metal'))], 'metal'), 'unknown');
    assert.equal(support([only('metal', 'vulkan'), possible(exclude('metal'))], 'vulkan'), 'allowed');
});

test('ignores comments and duplicate renderer names and reads CRLF continuation lists', () => {
    const pragmas = [
        pragma('// #pragma only_renderers d3d11'),
        pragma('/* #pragma exclude_renderers metal */'),
        pragma('/* 🎨 leading */ #pragma only_renderers metal metal \\\r\n vulkan /* d3d11 */ // glcore')
    ];
    for (const api of ['metal', 'vulkan']) assert.equal(support(pragmas, api), 'allowed');
    for (const api of ['d3d11', 'glcore']) assert.equal(support(pragmas, api), 'excluded');
});

test('defers unsupported spellings or malformed renderer lists conservatively', () => {
    for (const text of [
        '#pragma only_renderers unknown_renderer',
        '#pragma exclude_renderers unknown_renderer',
        '#pragma only_renderers metal,vulkan',
        '#pragma exclude_renderers'
    ]) assert.equal(support([pragma(text)], 'metal'), 'unknown', text);
    assert.equal(support([pragma('#pragma target 4.5')], 'metal'), 'allowed');
});

test('applies replacement and exclusion in native renderer pragma order', () => {
    assert.equal(support([only('metal'), exclude('metal')], 'metal'), 'excluded');
    assert.equal(support([exclude('metal'), only('metal')], 'metal'), 'allowed');
    assert.equal(support([only('metal'), only('vulkan')], 'metal'), 'excluded');
    assert.equal(support([only('vulkan'), only('metal')], 'metal'), 'allowed');
    const sequential = [exclude('metal'), exclude('vulkan')];
    assert.equal(support(sequential, 'metal'), 'excluded');
    assert.equal(support(sequential, 'vulkan'), 'excluded');
    assert.equal(support(sequential, 'glcore'), 'allowed');
    assert.equal(support([possible(exclude('metal')), only('metal')], 'metal'), 'allowed');
});

test('preserves interleaving of shared, active program and pragma-aware include renderer restrictions', async () => {
    const root = path.resolve('fixture', 'Renderer.shader');
    const text = [
        'Shader "Fixture/Renderer" {',
        '    HLSLINCLUDE',
        '    #pragma only_renderers vulkan',
        '    ENDHLSL',
        '    SubShader { Pass {',
        '        HLSLPROGRAM',
        '        #pragma only_renderers metal',
        '        #include "Ordinary.hlsl"',
        '        #include_with_pragmas "Enabled.hlsl"',
        '        #pragma only_renderers metal vulkan',
        '        ENDHLSL',
        '    } }',
        '}'
    ].join('\r\n');
    const files = new Map([
        [root, text],
        [path.resolve('fixture', 'Ordinary.hlsl'), '#pragma exclude_renderers glcore\n'],
        [path.resolve('fixture', 'Enabled.hlsl'), '#pragma exclude_renderers metal\n']
    ]);
    const read = async file => files.get(file);
    const resolve = async (from, specifier) => {
        const file = path.resolve(path.dirname(from), specifier);
        return files.has(file) ? file : undefined;
    };
    const [pass] = shaderPasses(root, text);
    const catalog = await readPassVariantGroups(pass, read, resolve);
    const selected = await analyzeVariant(pass, root, pass.offset, new Map(), read, resolve, () => false);
    const expected = [
        '#pragma only_renderers vulkan',
        '#pragma only_renderers metal',
        '#pragma exclude_renderers metal',
        '#pragma only_renderers metal vulkan'
    ];
    assert.equal(catalog.incomplete, false);
    assert.equal(catalog.rendererOrderIncomplete, false);
    assert.equal(selected.complete, true);
    for (const collection of [catalog.rendererPragmas, selected.rendererPragmas]) {
        assert.deepEqual(collection.map(({text}) => text.trim()), expected);
        assert.equal(support(collection, 'metal'), 'allowed');
    }
});
