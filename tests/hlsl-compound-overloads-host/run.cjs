const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {files} = require('../unity-hlsl-compound-overloads/fixtures.cjs');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const version = process.env.ADA_UNITY_VERSION || '6000.7.1f1';
    if (!/^\d+\.\d+\.\d+[abfp]\d+$/.test(version)) throw new Error('Invalid Unity fixture version: ' + version);
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const temp = realpathSync(mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ada-compound-')));
    const workspace = join(temp, 'project');
    try {
        for (const name of ['Assets', 'ProjectSettings', 'Packages', '.vscode'])
            mkdirSync(join(workspace, name), {recursive: true});
        for (const [name, source] of Object.entries(files))
            writeFileSync(join(workspace, 'Assets', name), source);
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        const includes = process.env.ADA_UNITY_EDITOR_INCLUDES;
        if (includes) {
            writeFileSync(join(workspace, '.vscode', 'settings.json'),
                JSON.stringify({'unityShaderAda.editorIncludes': realpathSync(includes)}));
        }
        await runLiveHost(workspace, 'hlsl-compound-overloads.cjs', extension, {temp});
    } finally {
        rmSync(temp, {recursive: true, force: true, maxRetries: 3});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
