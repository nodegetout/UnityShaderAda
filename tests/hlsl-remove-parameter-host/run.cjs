const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_REMOVE_PARAMETER_OUTPUT && realpathSync(process.env.ADA_REMOVE_PARAMETER_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-remove-parameter-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-remove-parameter/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');

        writeFileSync(join(workspace, 'Assets', 'ParameterControls.hlsl'), [
            'float Touch(inout float value) { value += 1.0; return value; }',
            'float RefuseUsed(float value, float spare) { return value + spare; }',
            'float RefuseOut(float value, out float spare) { return value; }',
            'float RefuseEffect(float value, float spare) { return value; }',
            'float UseEffect(float input) { return RefuseEffect(0.25f, Touch(input)); }',
            '#define PARAMETER_READ spare',
            'float RefuseMacro(float value, float spare) { return value + PARAMETER_READ; }',
            'float RefuseCollision(float value, float spare) { return value; }',
            'float RefuseCollision(float value) { return value + 1.0; }',
            'float UseCollision() { return RefuseCollision(0.25f, 0.5f); }',
            'float RefuseCapture(float value, float spare) { return value; }',
            'float RefuseCapture(uint value) { return value + 1.0; }',
            'float UseCapture() { return RefuseCapture(0.25f, 0.5f) + RefuseCapture(0.75f); }',
            '',
        ].join('\n'));

        writeFileSync(join(workspace, 'Assets', 'ParameterControls.shader'), [
            'Shader "Hidden/UnityShaderAda/ParameterRemovalControls" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex vert',
            '        #pragma fragment frag',
            '        #include "ParameterControls.hlsl"',
            '        float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '        float4 frag() : SV_Target { return float4(1, 0, 0, 1); }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'SingleParameter.shader'), [
            'Shader "Hidden/UnityShaderAda/SingleParameter" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex vert',
            '        #pragma fragment frag',
            '        float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '        float Single(float spare) { return 0.25f; }',
            '        float4 frag() : SV_Target { return float4(Single(1.0f), 0, 0, 1); }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-remove-parameter.cjs', extension);
        if (output) {
            for (const asset of ['RemoveParameter.shader', 'RemoveParameter.compute', 'ParameterPrototype.hlsl', 'ParameterDefinition.hlsl']) {
                copyFileSync(join(workspace, 'Assets', asset), join(output, asset));
            }
            console.log('Saved remove-parameter shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
