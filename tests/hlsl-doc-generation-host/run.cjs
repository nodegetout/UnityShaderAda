const {copyFileSync, cpSync, mkdtempSync, readdirSync, realpathSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const requestedOutput = process.env.ADA_HLSL_DOC_OUTPUT;
    const output = requestedOutput && realpathSync(requestedOutput);
    if (output && readdirSync(output).length) throw new Error('Expected an empty export directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-doc-generation-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, 'Assets'), join(workspace, 'Assets'), {recursive: true});
        await runLiveHost(workspace, 'hlsl-doc-generation.cjs', extension);
        if (output) {
            for (const name of ['GeneratedDocs.hlsl', 'GeneratedDocs.shader'])
                copyFileSync(join(workspace, 'Assets', name), join(output, name));
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
