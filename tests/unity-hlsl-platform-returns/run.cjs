const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {cpSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

const [editor, version = '6000.7.1f1'] = process.argv.slice(2);
assert.ok(editor && /^\d+\.\d+\.\d+[abfp]\d+$/.test(version), 'Pass the Unity executable and Editor version');

async function main() {
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'ada-platform-returns-')));
    const log = join(project, 'Editor.log');
    try {
        const assets = join(project, 'Assets');
        cpSync(join(__dirname, 'Assets'), assets, {recursive: true});
        mkdirSync(join(assets, 'Editor'));
        copyFileSync(join(__dirname, 'PlatformReturnsSmoke.cs'), join(assets, 'Editor', 'PlatformReturnsSmoke.cs'));
        mkdirSync(join(project, 'ProjectSettings'));
        mkdirSync(join(project, 'Packages'));
        writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), `m_EditorVersion: ${version}\n`);
        writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        const result = spawnSync(resolve(editor), ['-batchmode', '-force-metal', '-noUpm', '-projectPath', project,
            '-executeMethod', 'PlatformReturnsSmoke.Run', '-quit', '-logFile', log], {timeout: 300000});
        if (result.error) throw result.error;
        assert.equal(result.status, 0, log);
        const marker = 'ADA_PLATFORM_RETURNS Metal shader=22,12 compute=22,12';
        assert.ok(readFileSync(log, 'utf8').split(/\r?\n/).includes(marker), log);
        console.log(marker);
        if (process.env.ADA_PLATFORM_HOST === '1')
            await runLiveHost(project, 'hlsl-platform-returns.cjs', process.env.ADA_EXTENSION_ROOT || resolve(__dirname, '../..'));
        rmSync(project, {recursive: true, force: true});
    } catch (error) {
        console.error('Test project retained at ' + project);
        throw error;
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
