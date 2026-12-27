const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_ADD_PARAMETER_OUTPUT && realpathSync(process.env.ADA_ADD_PARAMETER_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-add-parameter-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const fixture = join(__dirname, '../unity-hlsl-add-parameter/Assets');
        cpSync(fixture, join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');

        writeFileSync(join(workspace, 'Assets', 'AddParameterControls.shader'), [
            'Shader "Hidden/UnityShaderAda/AddParameterControls" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex vert',
            '        #pragma fragment frag',
            '        float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '        float Sample(float value) { return value; }',
            '        float Exact(float value) { return value; }',
            '        float Clash(float value) { return value; }',
            '        float Clash(float value, float gain) { return value + gain; }',
            '        float4 frag() : SV_Target {',
            '            float gain = 0.75f;',
            '            float first = Sample(0.25f, gain);',
            '            float second = Sample(0.5f);',
            '            float valid = Exact(0.125f);',
            '            float extra = Exact(0.25f, 0.375f, 0.5f);',
            '            float overload = Clash(0.125f, 0.25f);',
            '            return float4(first, second, 0, 1);',
            '        }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-add-parameter.cjs', extension);
        if (output) {
            for (const name of readdirSync(fixture).filter(name => /\.(?:shader|compute|hlsl)$/.test(name))) {
                copyFileSync(join(workspace, 'Assets', name), join(output, name));
            }
            console.log('Saved add-parameter shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
