const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-compiler-pragma-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const assets = join(workspace, 'Assets');
        mkdirSync(assets);
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');

        writeFileSync(join(assets, 'CompilerOptions.shader'), [
            'Shader "Hidden/UnityShaderAda/CompilerPragmas" {',
            '    SubShader {',
            '        Pass {',
            '            Name "First"',
            '            HLSLPROGRAM',
            '            #pragma vertex Vert',
            '            #pragma fragment Frag',
            '            #pragma multi_compile_local _ A_USED A_OTHER A_VISIBLE',
            '            #pragma target 4.5 // MODEL',
            '            #pragma target 4.5 ',
            '            #pragma require ',
            '            #pragma require integers  compute',
            '            #pragma require integers : A_USED  A_OTHER',
            '            #pragma only_renderers metal  glcore',
            '            #pragma exclude_renderers vulkan  metal',
            '            #pragma only_renderers metal \\',
            '                glcore ',
            '            // #pragma target 4.5',
            '            float4 Vert(float4 position : POSITION) : SV_Position { return position; }',
            '            float4 Frag() : SV_Target { return float4(1, 0, 0, 1); }',
            '            ENDHLSL',
            '        }',
            '        Pass {',
            '            Name "Second"',
            '            HLSLPROGRAM',
            '            #pragma vertex Vert',
            '            #pragma fragment Frag',
            '            #pragma multi_compile_local _ B_ONLY',
            '            #pragma require integers : ',
            '            float4 Vert(float4 position : POSITION) : SV_Position { return position; }',
            '            float4 Frag() : SV_Target { return float4(0, 1, 0, 1); }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ].join('\r\n'));

        writeFileSync(join(assets, 'CompilerOptions.compute'), [
            '#pragma kernel CSMain',
            '#pragma target 4.5 // COMPUTE MODEL',
            '#pragma require integers ',
            '#pragma only_renderers metal ',
            'RWStructuredBuffer<float> Output;',
            '[numthreads(1, 1, 1)]',
            'void CSMain(uint3 id : SV_DispatchThreadID) { Output[id.x] = 1; }',
            '',
        ].join('\r\n'));
        await runLiveHost(workspace, 'compiler-pragma-completion.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
