const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');
const {aliasHeader, cases, shaderSource} = require('../unity-hlsl-alias-members/fixtures.cjs');

async function main() {
    const version = process.env.ADA_UNITY_VERSION || '6000.7.1f1';
    if (!/^\d+\.\d+\.\d+[abfp]\d+$/.test(version)) throw new Error('Invalid Unity fixture version: ' + version);
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const editorIncludes = process.env.ADA_UNITY_EDITOR_INCLUDES;
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-alias-members-')));
    try {
        const assets = join(workspace, 'Assets');
        mkdirSync(assets);
        writeFileSync(join(assets, 'AliasTypes.hlsl'), aliasHeader);
        for (const [name, body] of Object.entries(cases)) {
            writeFileSync(join(assets, name + '.shader'), shaderSource(name, body));
        }
        const utf16 = 'UnknownAliasedFieldUtf16';
        const base = cases.UnknownAliasedField;
        writeFileSync(join(assets, utf16 + '.shader'), shaderSource(utf16, {...base, probe: '/* 𝄞 */ ' + base.probe}));
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        const settings = {'editor.wordBasedSuggestions': 'off'};
        if (editorIncludes) settings['unityShaderAda.editorIncludes'] = realpathSync(editorIncludes);
        mkdirSync(join(workspace, '.vscode'));
        writeFileSync(join(workspace, '.vscode', 'settings.json'), JSON.stringify(settings, null, 2) + '\n');
        await runLiveHost(workspace, 'hlsl-alias-members.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
