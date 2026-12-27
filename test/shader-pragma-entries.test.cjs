const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderEntries} = require('../out/entries');
const {scanHlslDirectives} = require('../out/hlslFunctionBindings');
const {programCompletion} = require('../out/programCompletion');
const {visibleSegments} = require('../out/shader');

test('finds geometry, hull, domain, and Surface callbacks with precise CRLF positions', () => {
    const prefix = '// 🎨 preceding source\r\n';
    const text = [
        '#pragma geometry GeometryEntry',
        '#pragma hull HullEntry',
        '#pragma domain DomainEntry',
        '#pragma surface SurfaceEntry Lambert vertex:DeformVertex \\',
        '    finalcolor:ModifyColor finalgbuffer:ModifyGBuffer tessellate:ComputeTess',
        '#pragma surface AdditionalEntry Lambert alpha:fade exclude_path:deferred',
        '// #pragma geometry FakeEntry'
    ].join('\r\n');
    const stageByName = [
        ['GeometryEntry', 'geometry'], ['HullEntry', 'hull'], ['DomainEntry', 'domain'],
        ['SurfaceEntry', 'surface'], ['DeformVertex', 'surface', 'vertex'],
        ['ModifyColor', 'surface', 'finalcolor'], ['ModifyGBuffer', 'surface', 'finalgbuffer'],
        ['ComputeTess', 'surface', 'tessellate'], ['AdditionalEntry', 'surface']
    ];
    const scanned = scanHlslDirectives({offset: prefix.length, text});
    assert.equal(scanned.balanced, true);
    assert.deepEqual(scanned.entries.map(({name, stage, modifier}) => modifier ? [name, stage, modifier] : [name, stage]), stageByName);
    assert.deepEqual(scanned.entries.map(({name, start, end, conditional}) =>
        [(prefix + text).slice(start, end), start, conditional]),
    stageByName.map(([name]) => [name, prefix.length + text.indexOf(name), false]));
});

test('uses the containing pass and inherited program only, and keeps conditional pragmas out of static entries', () => {
    const shader = [
        'Shader "Fixture/Pragma" { SubShader {',
        '    CGINCLUDE',
        '    float4 SharedCallback() { return 0; }',
        '    ENDCG',
        '    Pass {',
        '        CGPROGRAM',
        '        #pragma surface Shade Lambert vertex:SharedCallback finalcolor:Tint',
        '        #pragma geometry Geo',
        '        float4 Tint() { return 0; }',
        '        ENDCG',
        '    }',
        '    Pass {',
        '        CGPROGRAM',
        '        #pragma hull HullOnly',
        '        float4 OtherPass() { return 0; }',
        '        ENDCG',
        '    }',
        '    Pass {',
        '        CGPROGRAM',
        '        #if ACTIVE',
        '        #pragma domain ConditionalDomain',
        '        #pragma surface Tentative Lambert finalcolor:ConditionalColor',
        '        #endif',
        '        ENDCG',
        '    }',
        '} }'
    ].join('\r\n');
    const entries = shaderEntries(shader);
    assert.deepEqual(entries.map(entry => entry.name), ['Shade', 'SharedCallback', 'Tint', 'Geo', 'HullOnly']);
    assert.deepEqual(entries.map(entry => shader.slice(entry.offset, entry.offset + entry.name.length)),
        entries.map(entry => entry.name));
    assert.match(entries[2].visible[0].text, /float4 Tint\(/);
    assert.doesNotMatch(entries[2].visible[0].text, /OtherPass/);
    assert.match(entries[2].visible[1].text, /float4 SharedCallback\(/);
    assert.match(entries.at(-1).visible[0].text, /float4 OtherPass\(/);

    const offset = shader.indexOf('ConditionalDomain');
    const active = visibleSegments(shader, offset, true)[0];
    const scoped = scanHlslDirectives(active);
    assert.deepEqual(scoped.entries.map(({name, conditional}) => [name, conditional]),
        [['ConditionalDomain', true], ['Tentative', true], ['ConditionalColor', true]]);
});

test('completes only visible functions at a Surface modifier value', () => {
    const shader = [
        'Shader "Fixture/Completion" { SubShader {',
        '    CGINCLUDE',
        '    #define SHARED_MACRO 1',
        '    float sharedVariable;',
        '    float4 SharedCallback() { return 0; }',
        '    ENDCG',
        '    Pass {',
        '        CGPROGRAM',
        '        #pragma surface SurfaceEntry Lambert vertex:SharedCallback \\',
        '            finalcolor:Ti alpha:fade',
        '        #pragma multi_compile _ TONEMAP',
        '        float tintVariable;',
        '        float4 Tint() { return 0; }',
        '        float4 SurfaceEntry() { return 0; }',
        '        ENDCG',
        '    }',
        '    Pass {',
        '        CGPROGRAM',
        '        float4 OutsidePass() { return 0; }',
        '        ENDCG',
        '    }',
        '} }'
    ].join('\r\n');
    const value = shader.indexOf('finalcolor:Ti') + 'finalcolor:Ti'.length;
    const result = programCompletion(shader, visibleSegments(shader, value, true), value);
    assert.equal(result.useLanguageKeywords, false);
    assert.deepEqual(new Set(result.items.map(item => item.name)), new Set(['SharedCallback', 'Tint', 'SurfaceEntry']));
    assert.ok(result.items.every(item => item.kind === 'function'));

    const alpha = shader.indexOf('alpha:fade') + 'alpha:f'.length;
    assert.ok(!programCompletion(shader, visibleSegments(shader, alpha, true), alpha).items.some(item => item.kind === 'function'));
});
