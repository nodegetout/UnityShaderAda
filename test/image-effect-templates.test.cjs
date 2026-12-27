const assert = require('node:assert/strict');
const {test} = require('node:test');
const {shaderTemplate} = require('../out/shaderTemplates');

const kinds = ['builtin-image-effect', 'urp-fullscreen'];

test('normalizes Image Effect shader names and rejects invalid path segments and injection', () => {
    for (const kind of kinds) {
        const shader = shaderTemplate(kind, '  Hidden/图像效果/Gray Scale  ');
        assert.equal(shader.split('\n', 1)[0], 'Shader "Hidden/图像效果/Gray Scale"');
        for (const invalid of [
            '', '  ', 'Hidden/"\nFallback', 'Hidden/Bad\\Name', 'Hidden/Bad\0Name',
            'Hidden/Bad\u007fName', 'Hidden/Bad\u2028Name', 'Hidden/Bad\u2029Name',
            'Hidden//Effect', 'Hidden/ /Effect', 'Hidden/../Effect', 'Hidden/./Effect', '/Hidden', 'Hidden/',
        ]) {
            assert.throws(() => shaderTemplate(kind, invalid), /valid shader name/, JSON.stringify([kind, invalid]));
        }
    }
});

test('uses the Built-in Graphics.Blit source property and image-effect entry points', () => {
    const shader = shaderTemplate('builtin-image-effect', 'Hidden/Effect');
    assert.ok(shader.includes('        _MainTex ("Source", 2D) = "white" {}'));
    assert.match(shader, /Name "ImageEffect"\n {12}CGPROGRAM\n {12}#pragma vertex vert_img\n {12}#pragma fragment Frag\n {12}#include "UnityCG\.cginc"/);
    assert.match(shader, /sampler2D _MainTex;\n {12}half _EffectStrength;/);
    assert.match(shader, /half4 Frag\(v2f_img input\) : SV_Target\n {12}\{\n {16}half4 color = tex2D\(_MainTex, input.uv\);/);
    assert.match(shader, /\n {12}ENDCG\n/);
    assert.doesNotMatch(shader, /"RenderPipeline"|_BlitTexture|SAMPLE_TEXTURE2D_X/);
});

test('uses the URP Full Screen Pass Core Blit include and stereo texture sampling', () => {
    const shader = shaderTemplate('urp-fullscreen', 'Hidden/Effect');
    assert.ok(shader.includes('Tags { "RenderPipeline" = "UniversalPipeline" }'));
    assert.match(shader, /Name "Fullscreen"\n {12}HLSLPROGRAM\n {12}#pragma vertex Vert\n {12}#pragma fragment Frag\n {12}#pragma target 3\.5/);
    assert.ok(shader.includes('#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"'));
    assert.ok(shader.includes('#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"'));
    assert.match(shader, /CBUFFER_START\(UnityPerMaterial\)\n {16}half _EffectStrength;\n {12}CBUFFER_END/);
    assert.match(shader, /half4 Frag\(Varyings input\) : SV_Target\n {12}\{\n {16}UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX\(input\);\n {16}half4 color = SAMPLE_TEXTURE2D_X\(_BlitTexture, sampler_LinearClamp, input.texcoord\);/);
    assert.match(shader, /\n {12}ENDHLSL\n/);
    assert.doesNotMatch(shader, /_MainTex|UnityCG\.cginc/);
});

test('declares fullscreen render state and defaults to original color and alpha', () => {
    for (const kind of kinds) {
        const shader = shaderTemplate(kind, 'Hidden/Effect');
        assert.ok(shader.includes('        _EffectStrength ("Grayscale Strength", Range(0, 1)) = 0'), kind);
        assert.match(shader, /\n {8}Cull Off\n {8}ZWrite Off\n {8}ZTest Always\n/, kind);
        assert.equal(shader.match(/^ {8}Pass$/gm)?.length, 1, kind);
        const processing = [
            'half gray = dot(color.rgb, half3(0.2126h, 0.7152h, 0.0722h));',
            'color.rgb = lerp(color.rgb, half3(gray, gray, gray), _EffectStrength);',
            'return color;',
        ];
        assert.ok(shader.includes(processing.map(line => ' '.repeat(16) + line).join('\n')), kind);
        assert.doesNotMatch(shader, /\bcolor\.(?:a|w)\s*=/, kind);
    }
});
