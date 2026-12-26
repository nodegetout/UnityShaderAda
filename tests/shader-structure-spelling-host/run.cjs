const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

const urpPackage = 'com.unity.render-pipelines.universal';
const lighting = 'Packages/' + urpPackage + '/ShaderLibrary/Lighting.hlsl';

function file(root, relative, body) {
    const path = join(root, relative);
    mkdirSync(resolve(path, '..'), {recursive: true});
    writeFileSync(path, body);
}

function shader(name, preamble, body) {
    return [
        'Shader "Fixture/' + name + '" {',
        '    SubShader {',
        '        Pass {',
        '            HLSLPROGRAM',
        '            #pragma vertex vert',
        '            #pragma fragment frag',
        ...preamble,
        '            float4 vert(float4 position : POSITION) : SV_Position { return position; }',
        '            float4 frag() : SV_Target {',
        ...body,
        '            }',
        '            ENDHLSL',
        '        }',
        '    }',
        '}',
        ''
    ].join('\n');
}

async function main() {
    const workspace = mkdtempSync(join(tmpdir(), 'ada-shader-diagnostics-'));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const include = ['            #include "' + lighting + '"'];
    const typo = ['                return GetMainLigth();'];
    try {
        for (const project of ['BuiltIn', 'Urp']) {
            file(workspace, project + '/ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 6000.7.1f1\n');
            const dependencies = project === 'Urp' ? {[urpPackage]: '17.0.3'} : {};
            file(workspace, project + '/Packages/manifest.json', JSON.stringify({dependencies}) + '\n');
        }
        file(workspace, 'Urp/Packages/' + urpPackage + '/package.json',
            JSON.stringify({name: urpPackage, version: '17.0.3', displayName: 'URP test fixture'}) + '\n');
        file(workspace, 'Urp/' + lighting, 'float4 GetMainLight() { return float4(1, 1, 1, 1); }\n');
        file(workspace, 'Urp/Assets/Spelling.shader', shader('Spelling', include, typo));
        file(workspace, 'Urp/Assets/LocallyDefined.shader', shader('LocallyDefined', [
            ...include,
            '            float4 GetMainLigth() { return float4(1, 0, 0, 1); }'
        ], typo));
        file(workspace, 'BuiltIn/Assets/Unrelated.shader', shader('Unrelated', [], typo));
        file(workspace, 'BuiltIn/Assets/Unbalanced.shader', shader('Unbalanced', [], [
            '                return float4(float2(1.0, 2.0], 0.0, 1.0);'
        ]));
        file(workspace, 'BuiltIn/Assets/Balanced.shader', shader('Balanced', [
            '            // Float argument noise: void GetMainLigth(] {',
            '            /* Misleading spans: } [ ) */'
        ], [
            '                float2 values[1];',
            '                values[0] = float2(1.0, 2.0);',
            '                return float4(values[0], 0.0, 1.0);'
        ]));
        await runLiveHost(workspace, 'shader-structure-spelling.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
