const {cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-return-members-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-return-members/Assets'), join(workspace, 'Assets'), {recursive: true});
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
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
