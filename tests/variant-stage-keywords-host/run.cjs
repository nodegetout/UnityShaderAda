const {copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_STAGE_KEYWORD_OUTPUT && realpathSync(process.env.ADA_STAGE_KEYWORD_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-stage-keywords-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        mkdirSync(join(workspace, 'Assets'));
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        const fixture = 'StageKeywords.shader';
        copyFileSync(join(__dirname, '../unity-variant-stage-keywords', fixture), join(workspace, 'Assets', fixture));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        // CodeLens only needs the preprocessor include graph. Unity's native test uses the real editor include.
        writeFileSync(join(workspace, 'Assets', 'UnityCG.cginc'), '// Isolated shader context host fixture.\n');
        await runLiveHost(workspace, 'variant-stage-keywords.cjs', extension);
        if (output) {
            copyFileSync(join(workspace, 'Assets', fixture), join(output, fixture));
            console.log('Unchanged stage-keyword shader exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
