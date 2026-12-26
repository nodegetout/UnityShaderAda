const {cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const project = mkdtempSync(join(tmpdir(), 'ada-variant-combinations-'));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, 'Assets'), join(project, 'Assets'), {recursive: true});
        mkdirSync(join(project, 'ProjectSettings'));
        writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        await runLiveHost(project, 'variant-combinations.cjs', extension);
    } finally {
        rmSync(project, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
