const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_UNUSED_LOCALS_OUTPUT && realpathSync(process.env.ADA_UNUSED_LOCALS_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-unused-locals-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-unused-locals/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'SourceDiagnostics.shader'), [
            'Shader "Fixture/SourceDiagnostics" {',
            '    SubShader {',
            '        Pass {',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ LATER_BRANCH',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '            void SetValue(out float outValue) { outValue = 1.0; }',
            '            float ChooseBranch(float input) {',
            '                float branchValue = input;',
            '                #if defined(LATER_BRANCH)',
            '                return branchValue;',
            '                #else',
            '                return input;',
            '                #endif',
            '            }',
            '            float4 frag() : SV_Target {',
            '                float unusedInShader = 1.0;',
            '                float4 qualified = 0.0;',
            '                SetValue(qualified.x);',
            '                float used = ChooseBranch(1.0);',
            '                return float4(used, 0, 0, 1);',
            '            }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'ComputeDiagnostics.compute'), [
            '#pragma kernel CSMain',
            'RWStructuredBuffer<uint> Output;',
            '[numthreads(1, 1, 1)]',
            'void CSMain(uint3 thread : SV_DispatchThreadID) {',
            '    uint unusedInCompute = 1;',
            '    Output[thread.x] = 1;',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-unused-locals.cjs', extension);
        if (output) {
            for (const asset of ['UnusedLocals.shader', 'UnusedLocals.hlsl', 'UnusedLocals.compute']) {
                copyFileSync(join(workspace, 'Assets', asset), join(output, asset));
            }
            console.log('Fixed shader files exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
