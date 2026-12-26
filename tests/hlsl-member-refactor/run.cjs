const {cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    if (process.argv.length > 3) throw new Error('Usage: node tests/hlsl-member-refactor/run.cjs [empty-project-directory]');
    const requested = process.argv[2] && resolve(process.argv[2]);
    const workspace = realpathSync(requested || mkdtempSync(join(tmpdir(), 'ada-member-refactor-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    if (readdirSync(workspace).length !== 0) throw new Error('Expected an empty project directory: ' + workspace);
    try {
        cpSync(join(__dirname, 'Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        const version = process.env.UNITY_EDITOR_VERSION || '6000.7.1f1';
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        await runLiveHost(workspace, 'hlsl-member-refactor.cjs', extension);
        if (requested) console.log('Renamed project retained at ' + workspace);
    } finally {
        if (!requested) rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
