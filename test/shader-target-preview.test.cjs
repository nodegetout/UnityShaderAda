const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {shaderPasses} = require('../out/passContexts');
const {unknownMacro} = require('../out/preprocessor');
const {analyzeVariant} = require('../out/variantAnalysis');
const {analyzedShaderTargetPragmas, shaderTargetMacro, staticShaderTargetPragmas} = require('../out/shaderTarget');

const pragma = (text, possible) => ({text, ...(possible ? {possible} : {})});
const baseline = pragma('#pragma target 3.0');
const conditional = pragma('#pragma target 4.5 FAVOR_A FAVOR_B');
const selected = (...names) => new Map(names.map(name => [name, '1']));

test('projects declared targets to Unity macro values and ORs the keyword suffix list', () => {
    assert.equal(shaderTargetMacro([baseline, conditional], selected()), '30');
    for (const keywords of [['FAVOR_A'], ['FAVOR_B'], ['FAVOR_A', 'FAVOR_B']])
        assert.equal(shaderTargetMacro([baseline, conditional], selected(...keywords)), '45', keywords.join(' '));
    assert.equal(shaderTargetMacro([baseline, conditional], selected('UNRELATED')), '30');
});

test('returns unknown only when a possible pragma or unknown keyword can affect the answer', () => {
    const unknown = new Map([['FAVOR_A', unknownMacro]]);
    assert.equal(shaderTargetMacro([baseline, conditional], unknown), undefined);
    assert.equal(shaderTargetMacro([baseline, pragma('#pragma target 4.5', true)], selected()), undefined);
    assert.equal(shaderTargetMacro([baseline, pragma('#pragma target 4.5', true), conditional], selected('FAVOR_B')), '45');
    assert.equal(shaderTargetMacro([baseline, conditional], new Map([...unknown, ['FAVOR_B', '1']])), '45');
});

test('does not mistake comments, strings, and malformed model tokens for supported targets', () => {
    for (const comment of [
        '// #pragma target 5.0',
        '/* #pragma target 5.0 */',
        'const char * message = "#pragma target 5.0";'
    ]) assert.equal(shaderTargetMacro([baseline, pragma(comment)], selected()), '30');
    for (const malformed of ['45', '4.5.0', '4.5 : FAVOR_A'])
        assert.equal(shaderTargetMacro([baseline, pragma('#pragma target ' + malformed)], selected('FAVOR_A')), undefined);
    const raw = [
        '/* preceding comment */ #pragma target 3.0 // trailing comment',
        '#pragma target 4.5 \\',
        ' FAVOR_A'
    ].join('\r\n');
    assert.equal(shaderTargetMacro(staticShaderTargetPragmas([raw]), selected('FAVOR_A')), '45');
});

test('projects possible targets across real variants and respects pragma forwarding and pass boundaries', async () => {
    const dir = path.resolve('fixture');
    const root = path.join(dir, 'Target.shader');
    const source = [
        'Shader "Fixture/Target" {',
        '    HLSLINCLUDE',
        '    #pragma target 3.0',
        '    ENDHLSL',
        '    SubShader {',
        '        Pass { Name "A"',
        '            HLSLPROGRAM',
        '            #include "NonPragma.hlsl"',
        '            #include_with_pragmas "Forwarder.hlsl"',
        '            ENDHLSL',
        '        }',
        '        Pass { Name "B"',
        '            HLSLPROGRAM',
        '            ENDHLSL',
        '        }',
        '    }',
        '}'
    ].join('\r\n');
    const files = new Map([
        [root, source],
        [path.join(dir, 'NonPragma.hlsl'), '#pragma target 5.0\n#include_with_pragmas "LeafNonPragma.hlsl"\n'],
        [path.join(dir, 'LeafNonPragma.hlsl'), '#pragma target 5.0\n'],
        [path.join(dir, 'Forwarder.hlsl'), '#include_with_pragmas "TargetOption.hlsl"\n'],
        [path.join(dir, 'TargetOption.hlsl'), '#if SHADER_API_METAL\n#pragma target 4.5 FAVOR_A\n#endif\n']
    ]);
    const [passA, passB] = shaderPasses(root, source);
    const pragmasFor = async (pass, environment) => {
        const analysis = await analyzeVariant(pass, root, pass.offset, selected('FAVOR_A'), async file => files.get(file),
            async (from, specifier) => {
                const file = path.resolve(path.dirname(from), specifier);
                return files.has(file) ? file : undefined;
            }, () => false, environment);
        assert.equal(analysis.complete, true);
        return analyzedShaderTargetPragmas(analysis);
    };
    const possible = await pragmasFor(passA, {});
    assert.ok(possible.some(item => item.possible === true && item.text.includes('4.5')));
    assert.ok(!possible.some(item => item.text.includes('5.0')));
    assert.equal(shaderTargetMacro(possible, selected('FAVOR_A')), undefined);
    assert.equal(shaderTargetMacro(possible, selected()), '30');
    assert.equal(shaderTargetMacro(await pragmasFor(passA, {graphicsApi: 'metal'}), selected('FAVOR_A')), '45');
    assert.equal(shaderTargetMacro(await pragmasFor(passA, {graphicsApi: 'd3d11'}), selected('FAVOR_A')), '30');
    assert.equal(shaderTargetMacro(await pragmasFor(passB, {}), selected('FAVOR_A')), '30');
});

test('matches measured graphics defaults, model encodings, feature floors, and Compute absence', () => {
    const noKeywords = selected();
    assert.equal(shaderTargetMacro([], noKeywords), '25');
    assert.equal(shaderTargetMacro([pragma('#pragma target 2.0')], noKeywords), '20');
    assert.equal(shaderTargetMacro([pragma('#pragma target 4.0')], noKeywords), '35');
    assert.equal(shaderTargetMacro([pragma('#pragma target 4.6')], noKeywords), '45');
    assert.equal(shaderTargetMacro([pragma('#pragma target 5.0')], noKeywords), '45');
    const target45WithOptional50 = [
        pragma('#pragma target 4.5'), pragma('#pragma target 5.0 QUALITY_HIGH')
    ];
    assert.equal(shaderTargetMacro(target45WithOptional50, noKeywords), '45');
    assert.equal(shaderTargetMacro(target45WithOptional50, selected('QUALITY_HIGH')), '45');
    assert.equal(shaderTargetMacro(target45WithOptional50, new Map([['QUALITY_HIGH', unknownMacro]])), '45');
    for (const declarations of [[baseline, pragma('#pragma target 4.5')], [pragma('#pragma target 4.5'), baseline]])
        assert.equal(shaderTargetMacro(declarations, noKeywords), '45');
    for (const feature of ['compute', 'msaatex']) {
        assert.equal(shaderTargetMacro([baseline, pragma('#pragma require ' + feature)], noKeywords), '45', feature);
    }
    for (const feature of ['integers', 'randomwrite', 'mrt8', 'tessellation', 'geometry'])
        assert.equal(shaderTargetMacro([pragma('#pragma require ' + feature)], noKeywords), '25', feature);
    for (const stage of ['geometry', 'hull', 'domain'])
        assert.equal(shaderTargetMacro([baseline, pragma('#pragma ' + stage + ' Render')], noKeywords), undefined, stage);
    assert.equal(shaderTargetMacro([pragma('#pragma target 4.5'), pragma('#pragma require compute')], noKeywords, true),
        undefined);
});
