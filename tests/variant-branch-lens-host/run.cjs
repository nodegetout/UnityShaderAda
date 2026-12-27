const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_BRANCH_LENS_OUTPUT && realpathSync(process.env.ADA_BRANCH_LENS_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-variant-branch-lens-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const fixture = join(__dirname, '../unity-variant-branch-lens/Assets');
        cpSync(fixture, join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');

        writeFileSync(join(workspace, 'Assets', 'BranchLensCompute.compute'), [
            '#pragma kernel CSMain',
            '#pragma multi_compile_local _ FEATURE_ON',
            'RWStructuredBuffer<float> Output;',
            '#if defined(FEATURE_ON)',
            'float Feature() { return 1; } // COMPUTE_ON',
            '#else',
            'float Feature() { return 0; } // COMPUTE_OFF',
            '#endif',
            '#if defined(SHADER_API_METAL)',
            'float Api() { return 1; } // UNKNOWN_ON',
            '#else',
            'float Api() { return 0; } // UNKNOWN_OFF',
            '#endif',
            '[numthreads(1, 1, 1)]',
            'void CSMain(uint3 id : SV_DispatchThreadID) { Output[id.x] = Feature() + Api(); }',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'EmbeddedBranchLens.shader'), [
            'Shader "Hidden/UnityShaderAda/EmbeddedBranchLens" {',
            '    HLSLINCLUDE',
            '    #if defined(FEATURE_ON)',
            '    float SharedValue() { return 1.0; } // EMBEDDED_ON',
            '    #else',
            '    float SharedValue() { return 0.0; } // EMBEDDED_OFF',
            '    #endif',
            '    ENDHLSL',
            '    SubShader {',
            '        Pass {',
            '            Name "EmbeddedA"',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ FEATURE_ON',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; } // EMBEDDED_A',
            '            float4 frag() : SV_Target { return float4(SharedValue(), 0, 0, 1); }',
            '            ENDHLSL',
            '        }',
            '        Pass {',
            '            Name "EmbeddedB"',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ FEATURE_ON',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; } // EMBEDDED_B',
            '            float4 frag() : SV_Target { return float4(SharedValue(), 0, 0, 1); }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'variant-branch-lens.cjs', extension);
        if (output) {
            for (const name of readdirSync(fixture).filter(name => /\.(?:shader|compute|hlsl)$/.test(name))) {
                copyFileSync(join(workspace, 'Assets', name), join(output, name));
            }
            console.log('Saved branch-lens shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
