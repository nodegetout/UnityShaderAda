const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_PROJECT_RESET_OUTPUT && realpathSync(process.env.ADA_PROJECT_RESET_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-variant-project-reset-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const fixture = join(__dirname, '../unity-variant-project-reset/Assets');
        for (const name of ['ProjectA', 'ProjectB']) {
            const project = join(workspace, name);
            mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
            mkdirSync(join(project, 'Packages'));
            cpSync(fixture, join(project, 'Assets'), {recursive: true});
            writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
            writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
            writeFileSync(join(project, 'Assets', 'UnityCG.cginc'), '// Isolated preprocessor include.\n');
        }
        const scratch = [
            'Shader "Hidden/UnityShaderAda/ResetScratch" {',
            '    SubShader {',
            '        Pass {',
            '            Name "Suppressed"',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ FIRST SECOND',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; } // SUPPRESSED',
            '            float4 frag() : SV_Target {',
            '                #if defined(FIRST)',
            '                return float4(1, 0, 0, 1); // SUPPRESSED_FIRST',
            '                #elif defined(SECOND)',
            '                return float4(0, 1, 0, 1); // SUPPRESSED_SECOND',
            '                #else',
            '                return float4(0, 0, 1, 1); // SUPPRESSED_NONE',
            '                #endif',
            '            }',
            '            ENDHLSL',
            '        }',
            '        Pass {',
            '            Name "StaticOnly"',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ FEATURE_ON',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; } // STATIC_ONLY',
            '            float4 frag() : SV_Target {',
            '                #if defined(FEATURE_ON)',
            '                return float4(1, 0, 0, 1); // STATIC_ON',
            '                #else',
            '                return float4(0, 0, 1, 1); // STATIC_OFF',
            '                #endif',
            '            }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ];
        writeFileSync(join(workspace, 'ProjectA', 'Assets', 'ResetScratch.shader'), scratch.join('\n'));
        await runLiveHost(workspace, 'variant-project-reset.cjs', extension);
        if (output) {
            for (const name of ['VariantBranchLens.shader', 'BranchLensShared.hlsl', 'ResetKeywords.compute']) {
                copyFileSync(join(workspace, 'ProjectA', 'Assets', name), join(output, name));
            }
            console.log('Unchanged variant reset fixtures exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
