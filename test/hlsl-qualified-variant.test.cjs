const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const {hlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');
const {analyzeVariant} = require('../out/variantAnalysis');

function fixture() {
    const base = path.resolve('fixture', 'Assets');
    const file = name => path.join(base, name);
    const root = file('Main.shader');
    const source = [
        'Shader "Fixture/QualifiedVariant" { SubShader { Pass {',
        'Name "A"',
        'HLSLPROGRAM',
        '// 🎨 absolute UTF-16 call offsets',
        '#include "Bridge.hlsl"',
        'float Read() { return ::Tone::Shade(float(1)); }',
        'ENDHLSL',
        '} } }'
    ].join('\r\n');
    const bridge = '#include "Options.hlsl"\r\n';
    const header = [
        '// 🎨 absolute UTF-16 declaration offsets',
        'namespace Tone {',
        '#if SHADER_API_METAL',
        '    float Shade(float value) { return value + 11; }',
        '    float Shade(float2 value) { return value.x + 12; }',
        '#else',
        '    float Shade(float value) { return value + 21; }',
        '    float Shade(uint value) { return value + 22; }',
        '#endif',
        '}'
    ].join('\r\n');
    const files = new Map([[root, source], [file('Bridge.hlsl'), bridge], [file('Options.hlsl'), header]]);
    const programs = hlslPrograms(root, source);
    const [pass] = programs;
    const resolve = async (from, specifier) => {
        const target = path.resolve(path.dirname(from), specifier);
        return files.has(target) ? target : undefined;
    };
    const offset = source.indexOf('Shade(float(1))');
    const location = hlslFunctionSelection(pass.segments[0], offset + 1);
    assert.ok(location);
    return {
        file, root, source, header,
        async projection(environment) {
            return analyzeVariant(pass, root, offset, new Map(), async name => files.get(name), resolve, () => false, environment);
        },
        lookup(projection, newName) {
            return indexHlslFunction(location, root, {
                programs, projection, includeCandidates: true, editorIncludes: false,
                async read(file) {
                    const text = files.get(file);
                    return text === undefined ? undefined : {file, text, version: 1};
                },
                resolve, cancelled: () => false
            }, newName);
        }
    };
}

test('queries exact qualified definitions and candidate groups in each selected projection', async () => {
    const workspace = fixture();
    const cases = [
        ['metal', 'Shade(float value) { return value + 11;', ['float', 'float2']],
        ['d3d11', 'Shade(float value) { return value + 21;', ['float', 'uint']]
    ];
    for (const [graphicsApi, spelling, types] of cases) {
        const projection = await workspace.projection({graphicsApi});
        assert.equal(projection.complete, true);
        const header = projection.sources.find(source => source.file === workspace.file('Options.hlsl'));
        assert.equal(header.includedFrom.source.file, workspace.file('Bridge.hlsl'));
        assert.equal(header.includedFrom.offset, 0);
        assert.equal(header.includedFrom.source.includedFrom.source.file, workspace.root);
        assert.equal(header.includedFrom.source.includedFrom.offset, workspace.source.indexOf('#include'));
        const result = await workspace.lookup(projection);
        assert.equal(result.ambiguous, false, graphicsApi);
        assert.equal(result.definition.source.file, workspace.file('Options.hlsl'));
        assert.equal(result.definition.token.start, workspace.header.indexOf(spelling));
        assert.deepEqual(result.visible.map(entry => entry.token.parameters[0].type), types);
        assert.equal(result.active.token.start, workspace.header.indexOf(spelling));
    }
});

test('does not prove a unique target in an unknown projection or make static rename variant-specific', async () => {
    const workspace = fixture();
    const automatic = await workspace.projection({});
    assert.equal(automatic.complete, true);
    const unresolved = await workspace.lookup(automatic);
    assert.ok(!unresolved || unresolved.ambiguous || !unresolved.active);
    const selected = await workspace.projection({graphicsApi: 'metal'});
    for (const projection of [undefined, selected]) {
        const rename = await workspace.lookup(projection, 'RenamedShade');
        assert.ok(!rename || rename.ambiguous || !rename.safe);
    }
});

test('binds each nested return through pasted macro names and per-kernel or platform conditionals', async () => {
    const folder = path.resolve(__dirname, '../tests/unity-hlsl-platform-returns/Assets');
    const file = path.join(folder, 'PlatformReturns.compute');
    const header = path.join(folder, 'PlatformReturns.hlsl');
    const text = readFileSync(file, 'utf8');
    const source = readFileSync(header, 'utf8');
    const sources = new Map([[file, text], [header, source]]);
    const read = name => Promise.resolve(sources.get(name));
    const resolve = async (from, include) => {
        const target = path.resolve(path.dirname(from), include);
        return sources.has(target) ? target : undefined;
    };
    const programs = hlslPrograms(file, text);
    for (const [graphicsApi, macros, wide] of [
        ['metal', new Map(), true], ['d3d11', new Map(), false], ['metal', new Map([['ADA_FORCE_PORTABLE', '1']]), false],
    ]) {
        const offset = wide ? source.indexOf('Pick(Platform::Make') : source.lastIndexOf('Pick(Platform::Make');
        const selection = hlslFunctionSelection({offset: 0, text: source}, offset);
        const projection = await analyzeVariant(programs[0], header, offset, macros, read, resolve, () => false, {graphicsApi});
        assert.ok(projection.complete && projection.active);
        const result = await indexHlslFunction(selection, header, {programs, projection, resolve, cancelled: () => false,
            editorIncludes: false, includeCandidates: true, rankOverloads: true,
            async read(name) { return {file: name, text: sources.get(name)}; }
        });
        assert.equal(result.active.token.parameters[0].type, wide ? 'float2' : 'float');
        assert.equal(result.active.token.returnType, wide ? 'VectorResult' : 'ScalarResult');
    }
});
