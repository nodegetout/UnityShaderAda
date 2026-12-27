const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {shaderPasses} = require('../out/passContexts');
const {analyzePreprocessor} = require('../out/preprocessor');
const {analyzeVariant} = require('../out/variantAnalysis');
const {readPassVariantGroups} = require('../out/variantPragmaIncludes');

const dir = path.resolve('fixture', 'Assets');
const root = path.join(dir, 'Main.shader');

function fixture(program, includes, shared = []) {
    const text = [
        'Shader "Fixture/Pragmas" {',
        '// 🎨',
        'HLSLINCLUDE', ...shared, 'ENDHLSL',
        'SubShader { Pass { HLSLPROGRAM\n', ...program, 'ENDHLSL', '} }',
        '}'
    ].join('\r\n');
    const files = new Map([[root, text], ...Object.entries(includes).map(([name, text]) => [path.join(dir, name), text])]);
    const [pass] = shaderPasses(root, text);
    const resolves = [];
    const read = async file => files.get(file);
    const resolve = async (from, specifier) => {
        resolves.push([from, specifier]);
        const target = path.resolve(path.dirname(from), specifier);
        return files.has(target) ? target : undefined;
    };
    return {
        resolves,
        catalog: options => readPassVariantGroups(pass, read, resolve, () => false, options),
        analyze: (env, legacy) => analyzeVariant(pass, root, pass.offset, new Map(), read, resolve, () => false, env, [], legacy)
    };
}

const names = catalog => catalog.groups.map(group => group.keywords);
const directives = records => records.map(({text}) => text.trim());

test('collects quoted and stringified pragma includes using earlier shared or ordinary-header macros', async () => {
    const outer = [
        '#pragma target 4.0',
        '#pragma exclude_renderers vulkan',
        '#include_with_pragmas STRING(LEAF)'
    ].join('\r\n');
    const leaf = [
        '// 🎨 file-local group location',
        '#pragma multi_compile _ LEAF_FEATURE',
        '#pragma only_renderers metal',
        '#pragma target 3.5',
        'float ForwardedEntry() { return 1; }'
    ].join('\r\n');
    const project = fixture([
        '#include "Setup.hlsl"',
        '#pragma only_renderers metal',
        '#include_with_pragmas OUTER',
        '#pragma target 4.5',
        '#pragma exclude_renderers metal'
    ], {
        'Setup.hlsl': '#define RAW(x) #x\n#define STRING(x) RAW(x)\n#define LEAF Leaf.hlsl\n',
        'Outer.hlsl': outer, 'Leaf.hlsl': leaf
    }, ['#define OUTER "Outer.hlsl"', '#pragma target 3.0']);
    const catalog = await project.catalog();
    assert.equal(catalog.incomplete, false);
    assert.equal(catalog.rendererOrderIncomplete, false);
    assert.deepEqual(names(catalog), [['LEAF_FEATURE']]);
    assert.deepEqual(catalog.locations, [{
        groupId: catalog.groups[0].id, file: path.join(dir, 'Leaf.hlsl'),
        offset: leaf.indexOf('#pragma multi_compile'), line: 1
    }]);
    assert.deepEqual(directives(catalog.targetPragmas), [
        '#pragma target 3.0', '#pragma target 4.0', '#pragma target 3.5', '#pragma target 4.5'
    ]);
    const expectedRenderers = [
        '#pragma only_renderers metal', '#pragma exclude_renderers vulkan',
        '#pragma only_renderers metal', '#pragma exclude_renderers metal'
    ];
    assert.deepEqual(directives(catalog.rendererPragmas), expectedRenderers);

    const analysis = await project.analyze({});
    assert.equal(analysis.complete, true);
    assert.deepEqual(directives(analysis.rendererPragmas), expectedRenderers);
    const resolvedLeaf = analysis.sources.find(source => source.file === path.join(dir, 'Leaf.hlsl'));
    assert.equal(resolvedLeaf.pragmas, true);
    assert.match(resolvedLeaf.segments[0].text, /float ForwardedEntry\(/);
});

test('keeps conditional macro-derived pragma paths out of the uncertain catalog', async () => {
    const project = fixture([
        '#if SHADER_API_METAL',
        '#define HEADER "Metal.hlsl"',
        '#else',
        '#define HEADER "Other.hlsl"',
        '#endif',
        '#include_with_pragmas HEADER',
        '#pragma multi_compile _ ROOT'
    ], {
        'Metal.hlsl': '#pragma multi_compile _ METAL_ONLY\n',
        'Other.hlsl': '#pragma multi_compile _ OTHER_ONLY\n'
    });
    const catalog = await project.catalog();
    assert.equal(catalog.incomplete, true);
    assert.deepEqual(names(catalog), [['ROOT']]);
    assert.deepEqual(project.resolves, []);
    const unknown = await project.analyze({});
    assert.equal(unknown.complete, false);
    assert.equal(unknown.sources.length, 1);
    const known = await project.analyze({graphicsApi: 'metal'});
    assert.equal(known.complete, true);
    assert.deepEqual(known.sources.filter(item => item.file !== root).map(({file}) => file), [path.join(dir, 'Metal.hlsl')]);
});

test('resolves ordinary computed angle headers while forwarding their pragmas only for legacy authorization', async () => {
    const legacyHeader = path.join(dir, 'Legacy.hlsl');
    const project = fixture([
        '#define HEADER <Legacy.hlsl>',
        '#include HEADER',
        '#pragma multi_compile _ ROOT'
    ], {'Legacy.hlsl': '#pragma multi_compile _ LEGACY\n#pragma target 4.5\nfloat Helper() { return 1; }'});
    const modern = await project.catalog();
    assert.equal(modern.incomplete, false);
    assert.deepEqual(names(modern), [['ROOT']]);
    assert.deepEqual(directives(modern.targetPragmas), []);
    const isLegacyProjectInclude = name => name === legacyHeader;
    const legacy = await project.catalog({legacyOrdinaryInclude: isLegacyProjectInclude});
    assert.equal(legacy.incomplete, false);
    assert.deepEqual(names(legacy).flat(), ['LEGACY', 'ROOT']);
    assert.deepEqual(directives(legacy.targetPragmas), ['#pragma target 4.5']);
    for (const [callback, eligible] of [[undefined, false], [isLegacyProjectInclude, true]]) {
        const result = await project.analyze({}, callback);
        assert.equal(result.complete, true);
        const header = result.sources.find(source => source.file === legacyHeader);
        assert.equal(header.pragmas, eligible);
        assert.match(header.segments[0].text, /float Helper\(/);
    }
});

test('keeps known earlier computed includes yet does not guess after an unresolved ordinary include', async () => {
    const project = fixture([
        '#define EARLY "Early.hlsl"',
        '#define LATE "Late.hlsl"',
        '#include_with_pragmas EARLY',
        '#include "Absent.hlsl"',
        '#include_with_pragmas LATE',
        '#pragma multi_compile _ ROOT'
    ], {
        'Early.hlsl': '#pragma multi_compile _ EARLY_OPTION\n',
        'Late.hlsl': '#pragma multi_compile _ LATE_OPTION\n'
    });
    const result = await project.catalog();
    assert.equal(result.incomplete, true);
    assert.deepEqual(names(result), [['EARLY_OPTION'], ['ROOT']]);
    assert.ok(project.resolves.some(([, name]) => name === 'Absent.hlsl'));
    assert.ok(!project.resolves.some(([, name]) => name === 'Late.hlsl'));
});

test('anchors a continued computed pragma include at the real hash and operand range', async () => {
    const raw = ['STRING(\\', '    Leaf.hlsl)'].join('\r\n');
    const source = [
        '// 🎨', '#define STRING(x) #x', '/* # ignored */ #include_with_pragmas ' + raw
    ].join('\r\n');
    const calls = [];
    const result = await analyzePreprocessor(source, new Map(), async (name, offset, macros, pragmas, range) => {
        calls.push({name, offset, pragmas, range});
        return macros;
    });
    assert.equal(result.complete, true);
    const start = source.indexOf(raw);
    assert.deepEqual(calls, [{
        name: 'Leaf.hlsl', offset: source.indexOf('#include_with_pragmas'), pragmas: true,
        range: {start, end: start + raw.length}
    }]);
});
