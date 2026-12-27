const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_CONFIGURE_ARGUMENTS_OUTPUT && realpathSync(process.env.ADA_CONFIGURE_ARGUMENTS_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-configure-arguments-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const fixture = join(__dirname, '../unity-hlsl-configure-arguments/Assets');
        cpSync(fixture, join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');

        await runLiveHost(workspace, 'hlsl-configure-arguments.cjs', extension);
        if (output) {
            for (const name of readdirSync(fixture).filter(name => /\.(?:shader|compute|hlsl)$/.test(name))) {
                copyFileSync(join(workspace, 'Assets', name), join(output, name));
            }
            console.log('Saved configured argument shaders exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
