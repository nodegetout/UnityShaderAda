const {cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-variant-diagnostics-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-variant-diagnostics/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'StandaloneDiagnostics.hlsl'), [
            'float Standalone(float input) {',
            '    float standaloneUnused = 1.0;',
            '    return input;',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'KernelDiagnostics.compute'), [
            '#pragma kernel DefaultKernel',
            '#pragma kernel AlternateKernel DIAG_ALT=1',
            'RWStructuredBuffer<float> Output;',
            'float ComputeChoice() {',
            '    float computeChosen = 0.25;',
            '    #if defined(DIAG_ALT)',
            '    computeChosen = 0.75;',
            '    #endif',
            '    return computeChosen;',
            '}',
            '[numthreads(1, 1, 1)]',
            'void DefaultKernel(uint3 id : SV_DispatchThreadID) { Output[id.x] = ComputeChoice(); }',
            '[numthreads(1, 1, 1)]',
            'void AlternateKernel(uint3 id : SV_DispatchThreadID) { Output[id.x] = ComputeChoice(); }',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'EmbeddedDiagnostics.shader'), [
            'Shader "Hidden/UnityShaderAda/EmbeddedDiagnostics" {',
            '    SubShader {',
            '        Pass {',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ DIAG_ALT',
            '            #pragma multi_compile_fog',
            '            float EmbeddedChoice() {',
            '                float embeddedChosen = 0.25;',
            '                #if defined(DIAG_ALT)',
            '                embeddedChosen = 0.75;',
            '                #endif',
            '                return embeddedChosen;',
            '            }',
            '            float FogChoice() {',
            '                float fogOn = 0.25;',
            '                float fogOff = 0.25;',
            '                #if defined(FOG_LINEAR)',
            '                fogOn = 0.75;',
            '                #else',
            '                fogOff = 0.75;',
            '                #endif',
            '                return fogOn + fogOff;',
            '            }',
            '            float GammaChoice() {',
            '                float gammaOn = 0.25;',
            '                float gammaOff = 0.25;',
            '                #if defined(UNITY_COLORSPACE_GAMMA)',
            '                gammaOn = 0.75;',
            '                #else',
            '                gammaOff = 0.75;',
            '                #endif',
            '                return gammaOn + gammaOff;',
            '            }',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '            float4 frag() : SV_Target { return float4(EmbeddedChoice(), FogChoice(), GammaChoice(), 1); }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-variant-diagnostics.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
