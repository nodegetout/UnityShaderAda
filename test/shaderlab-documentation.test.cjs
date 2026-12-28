const {test} = require('node:test');
const assert = require('node:assert/strict');
const {shaderLabDocumentation} = require('../out/shaderLabDocumentation');

test('looks up ShaderLab syntax in context while preserving original token spans', () => {
    const source = [
        'Shader "Fixture/🎨Documentation" {',
        '    Properties {',
        '        [HDR] _Tint("Color label", Color) = (0, 0, 0, 1)',
        '        _Array("Textures", 2DArray) = "" {}',
        '        _Roughness("Roughness", Range(0, 1)) = 0.5',
        '    }',
        '    SubShader {',
        '        LOD 100',
        '        Tags { "Queue" = "Opaque" }',
        '        UsePass "Fallback/SHADOW"',
        '        Pass {',
        '            Name "Forward"',
        '            AlphaToMask Off',
        '            ZWrite [Blend]',
        '            Tags { "LightMode" = "Forward" }',
        '            Blend SrcAlpha OneMinusSrcAlpha',
        '            BlendOp Add',
        '            ColorMask RG',
        '            Cull Off',
        '            ZWrite Off',
        '            ZTest Always',
        '            ZClip False',
        '            Offset -1, -1',
        '            Stencil { Ref 1 CompFront Always PassBack Keep Pass Replace }',
        '            /* Blend Off */',
        '            CGPROGRAM',
        '            float Blend = 0;',
        '            ENDCG',
        '        }',
        '    }',
        '    Fallback Off',
        '}',
    ].join('\r\n');
    const at = (string, advance = 0) => shaderLabDocumentation(source, source.indexOf(string) + advance);
    const shaderPass = at('Pass {');
    const stencilPass = at('Pass Replace');
    for (const [name, documentation] of [
        ['Shader', at('Shader "')], ['Properties', at('Properties {')], ['SubShader', at('SubShader {')],
        ['UsePass', at('UsePass "')], ['Pass', shaderPass], ['Pass', stencilPass], ['Fallback', at('Fallback Off')],
        ['Color', at(', Color)', 2)], ['2DArray', at('2DArray)')], ['Range', at('Range(0')],
        ...['LOD', 'Name', 'AlphaToMask', 'Blend', 'BlendOp', 'ColorMask', 'Cull', 'ZWrite', 'ZTest', 'ZClip', 'Offset', 'Stencil']
            .map(name => [name, at(name + (name === 'Stencil' ? ' {' : ' '))]),
    ]) {
        assert.equal(documentation?.name, name);
        assert.equal(source.slice(documentation.start, documentation.end), name);
        assert.match(documentation.url, /^https:\/\/docs\.unity3d\.com\//);
        assert.ok(documentation.summary && documentation.syntax);
    }
    assert.match(shaderPass.url, /SL-Pass\.html$/);
    assert.match(stencilPass.url, /SL-Stencil\.html$/);
    assert.equal(at('CompFront Always').syntax, 'CompFront <comparison>');
    assert.match(at('CompFront Always').summary, /front-facing/);
    assert.equal(at('PassBack Keep').syntax, 'PassBack <operation>');
    assert.match(at('PassBack Keep').summary, /back-facing/);
    assert.match(at('Tags { "Queue"').url, /SubShaderTags/);
    assert.match(at('Tags { "LightMode"').url, /PassTags/);
    for (const ignored of ['Color label', 'Fallback/SHADOW', 'Blend Off', 'Blend = 0', 'Replace']) {
        assert.equal(at(ignored), undefined, ignored);
    }
    assert.equal(at('[Blend]', 1), undefined);
});
