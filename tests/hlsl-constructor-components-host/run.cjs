const {cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-constructor-components-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-constructor-components/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'ConstructorControls.hlsl'), [
            '#define INPUT_STYLE float2(0.0, 1.0)',
            'float4 Controls(float4 source) {',
            '    float2 values[1];',
            '    values[0] = float2(1.0, 0.0);',
            '    float3 witness = float3(1.0, 2.0);',
            '    float4 splat = float4(0.5);',
            '    float4 castForm = (float4)0.0;',
            '    float4 mixed = float4(float2(1.0, 0.0), 0.0, 1.0);',
            '    float4 nested = float4(float3(0.0, 1.0, 0.0).xy, values[0]);',
            '    float4 swizzled = float4(source.xy, source.zw);',
            '    float4 macroInput = float4(INPUT_STYLE, 0.0, 1.0);',
            '    float4 dependentInput = float4(ExternalVector(), 0.0, 1.0);',
            '    float2x2 matrix = float2x2(1.0, 0.0, 0.0, 1.0);',
            '    return splat + castForm + mixed + nested + swizzled + macroInput + dependentInput;',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'ConstructorVariant.shader'), [
            'Shader "Hidden/UnityShaderAda/ConstructorVariant" {',
            '    SubShader {',
            '        Pass {',
            '            Name "ConstructorVariant"',
            '            HLSLPROGRAM',
            '            #pragma vertex vert',
            '            #pragma fragment frag',
            '            #pragma multi_compile_local _ CONSTRUCTOR_SHORT',
            '            float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '            float4 frag() : SV_Target {',
            '                #if defined(CONSTRUCTOR_SHORT)',
            '                return float4(float2(1, 0), 0.0);',
            '                #else',
            '                return float4(float2(1, 0), 0.0, 1.0);',
            '                #endif',
            '            }',
            '            ENDHLSL',
            '        }',
            '    }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-constructor-components.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
