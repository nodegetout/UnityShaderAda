const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_EXTRACT_LOCAL_OUTPUT && realpathSync(process.env.ADA_EXTRACT_LOCAL_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-extract-local-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-extract-local/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'ExtractControls.hlsl'), [
            'void WriteOutput(out float2 value) { value = float2(0, 0); }',
            'float ChangeInput(inout float input) { input += 1.0; return input; }',
            'float Rejected(float input) {',
            '    float ordinary = input + 0.25;',
            '    float conditional = input > 0 ? input * 2.0 : 0.0;',
            '    bool shortCircuit = input > 0 && (input + 0.5) > 1.0;',
            '    float2 target = 0.0;',
            '    WriteOutput(target.xy);',
            '    target.yx = float2(1, 0);',
            '    float afterSideEffect = ChangeInput(input) + (0.5f + 0.5f);',
            '    return ordinary + conditional + afterSideEffect;',
            '}',
            'float SwitchScope(float input, uint selector) {',
            '    switch (selector) {',
            '        case 0:',
            '            return input + 2.0f;',
            '        case 1: {',
            '            return input + 3.0f;',
            '        }',
            '        default:',
            '            return input;',
            '    }',
            '}',
            'float MixedArithmetic(float input) {',
            '    return input * 2;',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'EmbeddedExtract.shader'), [
            'Shader "Hidden/UnityShaderAda/EmbeddedExtract" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex vert',
            '        #pragma fragment frag',
            '        float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '        float4 frag() : SV_Target {',
            '            const float extractedValue = 0.0;',
            '            float shade = (0.25f + 0.125f);',
            '            return float4(shade + extractedValue, 0, 0, 1);',
            '        }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'ComputeExtract.compute'), [
            '#pragma kernel CSMain',
            'RWStructuredBuffer<uint> Output;',
            '[numthreads(1, 1, 1)]',
            'void CSMain(uint3 id : SV_DispatchThreadID) {',
            '    Output[id.x] = 1u + 2u;',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-extract-local.cjs', extension);
        if (output) {
            for (const asset of ['ExtractLocal.shader', 'ExtractLocal.hlsl', 'ExtractLocal.compute']) {
                copyFileSync(join(workspace, 'Assets', asset), join(output, asset));
            }
            console.log('Saved extract-refactor shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
