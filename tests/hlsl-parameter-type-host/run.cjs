const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_PARAMETER_TYPE_OUTPUT && realpathSync(process.env.ADA_PARAMETER_TYPE_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-parameter-type-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const fixture = join(__dirname, '../unity-hlsl-parameter-type/Assets');
        cpSync(fixture, join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');

        writeFileSync(join(workspace, 'Assets', 'ParameterTypeCollision.shader'), [
            'Shader "Hidden/UnityShaderAda/ParameterTypeCollision" {',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex vert',
            '        #pragma fragment frag',
            '        float4 vert(float4 position : POSITION) : SV_Position { return position; }',
            '        float Collision(int amount) { return float(amount / 2); }',
            '        float Collision(float amount) { return amount; }',
            '        float4 frag() : SV_Target { return float4(Collision(int(3)), 0, 0, 1); }',
            '        ENDHLSL',
            '    } }',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-parameter-type.cjs', extension);
        if (output) {
            for (const name of readdirSync(fixture).filter(name => /\.(?:shader|compute|hlsl)$/.test(name))) {
                copyFileSync(join(workspace, 'Assets', name), join(output, name));
            }
            console.log('Saved parameter-type shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
