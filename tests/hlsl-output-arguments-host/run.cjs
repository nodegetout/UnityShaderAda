const {cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-output-arguments-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-output-arguments/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'ArgumentControls.hlsl'), [
            'void Witness(out float output) { output = 0.0; }',
            'void ReadOrWrite(float input) {}',
            'void ReadOrWrite(out float2 output) { output = float2(0, 0); }',
            'void SetPayload(out float output) { output = 0.0; }',
            'void sincos(float angle, float first, float second) {}',
            '#define SetPayload(value) ((value) + 1.0)',
            'void Controls() {',
            '    Witness(1.25);',
            '    ReadOrWrite(0.25);',
            '    float fromMacro = SetPayload(0.5);',
            '    sincos(0.0, 0.25, 0.5);',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'VariantOutput.hlsl'), [
            '#ifndef ADA_VARIANT_OUTPUT_INCLUDED',
            '#define ADA_VARIANT_OUTPUT_INCLUDED',
            '#if defined(OUTPUT_REQUIRED)',
            'void ChooseLocal(out float target) { target = 1.0; }',
            '#else',
            'void ChooseLocal(float target) {}',
            '#endif',
            '#endif',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'VariantOutput.shader'), [
            'Shader "Hidden/UnityShaderAda/VariantOutput" {',
            '    SubShader {',
            '        Pass {',
            '            Name "OutputVariant"',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ OUTPUT_REQUIRED',
            '            #include "VariantOutput.hlsl"',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '            float4 frag() : SV_Target {',
            '                ChooseLocal(0.25);',
            '                return float4(1, 0, 0, 1);',
            '            }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-output-arguments.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
