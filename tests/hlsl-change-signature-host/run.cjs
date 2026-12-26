const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_CHANGE_SIGNATURE_OUTPUT && realpathSync(process.env.ADA_CHANGE_SIGNATURE_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-change-signature-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-change-signature/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'SignatureControls.hlsl'), [
            'float Touch(inout float input) { input += 1.0; return input; }',
            'float MoveCall(float amount, uint slot) { return amount + slot; }',
            'float UseCall(float input) { return MoveCall(Touch(input), 1u); }',
            'float MoveIncrement(float amount, uint slot) { return amount + slot; }',
            'float UseIncrement(float input) { return MoveIncrement(input++, 1u); }',
            'float MoveDefault(float amount, uint slot = 1u) { return amount + slot; }',
            'float UseDefault() { return MoveDefault(0.25); }',
            'float MoveClash(float amount, uint slot) { return amount + slot; }',
            'float MoveClash(uint slot, float amount) { return amount - slot; }',
            'float UseClash() { return MoveClash(0.25, 1u); }',
            'float MoveDynamic(float amount, uint slot) { return amount + slot; }',
            '#define DYNAMIC_CALL MoveDynamic',
            'float UseDynamic() { return DYNAMIC_CALL(0.25, 1u); }',
            '',
        ].join('\n'));
        writeFileSync(join(workspace, 'Assets', 'SignatureEntry.shader'), [
            'Shader "Hidden/UnityShaderAda/SignatureEntry" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex Entry',
            '        #pragma fragment frag',
            '        #include "SignatureControls.hlsl"',
            '        float4 Entry(float4 position : POSITION, uint instance : SV_InstanceID) : SV_Position { return position; }',
            '        float4 frag() : SV_Target { return float4(1, 0, 0, 1); }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-change-signature.cjs', extension);
        if (output) {
            const assets = join(workspace, 'Assets');
            for (const asset of readdirSync(join(__dirname, '../unity-hlsl-change-signature/Assets'))) {
                if (/\.(?:shader|hlsl|compute)$/.test(asset)) copyFileSync(join(assets, asset), join(output, asset));
            }
            console.log('Saved change-signature shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
