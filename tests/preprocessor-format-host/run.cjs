const {cpSync, mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = mkdtempSync(join(tmpdir(), 'ada-preprocessor-format-'));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, 'Assets'), join(workspace, 'Assets'), {recursive: true});
        await runLiveHost(workspace, 'preprocessor-format.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
