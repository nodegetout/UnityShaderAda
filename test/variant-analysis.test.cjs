const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {analyzeVariant} = require('../out/variantAnalysis');
const {shaderPasses} = require('../out/passContexts');
const {unknownMacro} = require('../out/preprocessor');

test('propagates selected keyword and include-point macros without moving source offsets', async () => {
    const root = path.resolve('fixture', 'Example.shader');
    const shared = path.resolve('fixture', 'Shared.hlsl');
    const dependency = path.resolve('fixture', 'Common.hlsl');
    const shader = `Shader "Variants" { SubShader {
        Pass { Name "A"
            HLSLPROGRAM
            #include "Common.hlsl"
            #define PASS_A 1
            #include "Shared.hlsl"
            ENDHLSL
        }
        Pass { Name "B"
            HLSLPROGRAM
            #define PASS_B 1
            #include "Shared.hlsl"
            ENDHLSL
        }
    } }`;
    const source = `#if defined(PASS_A) && LIMIT > 1
    float activeA;
    #else
    float activeB;
    #endif
    #ifdef FEATURE_ON
    float enabled;
    #else
    float disabled;
    #endif
    #if SHADER_API_D3D11
    float platformA;
    #else
    float platformB;
    #endif
    float cursor;
`;
    const files = new Map([[root, shader], [shared, source], [dependency, '#define LIMIT 4\n']]);
    const [a, b] = shaderPasses(root, shader);
    const analyze = (pass, initial) => analyzeVariant(pass, shared, source.indexOf('float cursor'), initial,
        async file => files.get(file), async (from, name) => path.resolve(path.dirname(from), name), () => false);
    const first = await analyze(a, new Map([['FEATURE_ON', '1']]));
    assert.ok(first.active);
    const visible = first.active.segments[0].text;
    assert.equal(visible.length, source.length);
    assert.equal(visible.indexOf('activeA'), source.indexOf('activeA'));
    assert.equal(visible.indexOf('enabled'), source.indexOf('enabled'));
    assert.ok(!visible.includes('activeB') && !visible.includes('disabled'));
    assert.ok(visible.includes('platformA') && visible.includes('platformB'));
    assert.equal(first.active.cursorMacros.get('SHADER_API_D3D11'), unknownMacro);
    assert.equal(first.active.cursorMacros.get('LIMIT'), '4');
    assert.equal(first.active.cursorMacros.get('PASS_A'), '1');
    assert.ok(first.active.inactive.some(range => source.slice(range.start, range.end).includes('activeB')));
    const other = await analyze(b, new Map());
    assert.match(other.active.segments[0].text, /float activeB;/);
    assert.match(other.active.segments[0].text, /float disabled;/);
    assert.ok(!other.active.cursorMacros.has('PASS_A'));

    const metal = await analyzeVariant(a, shared, source.indexOf('float cursor'), new Map(),
        async file => files.get(file), async (from, name) => path.resolve(path.dirname(from), name), () => false,
        {graphicsApi: 'metal', stage: 'fragment'});
    assert.match(metal.active.segments[0].text, /float platformB;/);
    assert.doesNotMatch(metal.active.segments[0].text, /float platformA;/);
    assert.equal(metal.active.cursorMacros.get('SHADER_API_METAL'), '1');
    assert.equal(metal.active.cursorMacros.get('SHADER_STAGE_FRAGMENT'), '1');
    assert.ok(!metal.active.cursorMacros.has('SHADER_API_D3D11'));
});
