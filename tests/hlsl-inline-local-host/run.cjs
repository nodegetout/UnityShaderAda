const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_INLINE_LOCAL_OUTPUT && realpathSync(process.env.ADA_INLINE_LOCAL_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-inline-local-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-inline-local/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'InlineControls.hlsl'), [
            '#define INLINE_LITERAL 0.25',
            'void WriteValue(out float value) { value = 0.5; }',
            'float ChangeValue(inout float value) { value += 1.0; return value; }',
            'float TestRejected(float input) {',
            '    float assigned = 0.125;',
            '    assigned = 0.25;',
            '    float outputValue = 0.125;',
            '    WriteValue(outputValue);',
            '    float sideEffect = ChangeValue(input);',
            '    float dependency = input;',
            '    float captured = dependency + 1.0;',
            '    dependency += 1.0;',
            '    float macroValue = INLINE_LITERAL;',
            '    return assigned + outputValue + sideEffect + captured + macroValue;',
            '}',
            'float CheckShadow() {',
            '    float repeat = 0.25;',
            '    float first = repeat;',
            '    {',
            '        float repeat = 0.75;',
            '        first += repeat;',
            '    }',
            '    return first + repeat;',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'EmbeddedInline.shader'), [
            'Shader "Hidden/UnityShaderAda/EmbeddedInline" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex vert',
            '        #pragma fragment frag',
            '        float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '        float4 frag() : SV_Target {',
            '            float shade = 0.25;',
            '            return float4(shade, 0, 0, 1);',
            '        }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'ComputeInline.compute'), [
            '#pragma kernel CSMain',
            'RWStructuredBuffer<uint> Output;',
            '[numthreads(1, 1, 1)]',
            'void CSMain(uint3 id : SV_DispatchThreadID) {',
            '    uint index = 1;',
            '    Output[id.x] = index;',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-inline-local.cjs', extension);
        if (output) {
            for (const asset of ['InlineLocal.shader', 'InlineLocal.hlsl', 'InlineLocal.compute']) {
                copyFileSync(join(workspace, 'Assets', asset), join(output, asset));
            }
            console.log('Saved inline-refactor shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
