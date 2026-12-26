const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_RETURN_MEMBERS_OUTPUT && realpathSync(process.env.ADA_RETURN_MEMBERS_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-return-members-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-return-members/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'RejectedReturnMembers.hlsl'), [
            '#include "ReturnPayload.hlsl"',
            'float4 Rejected() {',
            '    MissingPayload(1.0).returnedColor;',
            '    graph.BuildPayload(1.0).returnedColor;',
            '    BuildPayload(UnknownArgument()).returnedColor;',
            '    return 0;',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-return-members.cjs', extension);
        if (output) {
            for (const asset of ['ReturnMembers.shader', 'ReturnPayload.hlsl']) {
                copyFileSync(join(workspace, 'Assets', asset), join(output, asset));
            }
            console.log('Renamed shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
