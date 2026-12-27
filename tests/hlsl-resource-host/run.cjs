const {copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');
const {resourceHeader, cases, shaderSource, computeCases, computeSource} = require('../unity-hlsl-resource/fixtures.cjs');
const resourceApi = require('../unity-hlsl-resource-api/fixtures.cjs');

async function main() {
    const version = process.env.ADA_UNITY_VERSION || '6000.7.1f1';
    if (!/^\d+\.\d+\.\d+[abfp]\d+$/.test(version)) throw new Error('Invalid Unity fixture version: ' + version);
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const editorIncludes = process.env.ADA_UNITY_EDITOR_INCLUDES;
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-resource-')));
    try {
        const assets = join(workspace, 'Assets');
        mkdirSync(assets);
        writeFileSync(join(assets, 'ResourceTypes.hlsl'), resourceHeader);
        copyFileSync(join(__dirname, 'Assets', 'ResourceControls.compute'), join(assets, 'ResourceControls.compute'));

        for (const [name, body] of Object.entries(cases)) {
            writeFileSync(join(assets, name + '.shader'), shaderSource(name, body));
        }
        for (const [name, body] of Object.entries(computeCases)) {
            writeFileSync(join(assets, name + '.compute'), computeSource(body));
        }
        for (const [name, item] of Object.entries(resourceApi.cases)) {
            if (resourceApi.hostCases.includes(name))
                writeFileSync(join(assets, name + (item.compute ? '.compute' : '.shader')), resourceApi.source(name, item));
        }
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        const settings = {'editor.wordBasedSuggestions': 'off'};
        if (editorIncludes) settings['unityShaderAda.editorIncludes'] = realpathSync(editorIncludes);
        mkdirSync(join(workspace, '.vscode'));
        writeFileSync(join(workspace, '.vscode', 'settings.json'), JSON.stringify(settings, null, 2) + '\n');
        await runLiveHost(workspace, 'hlsl-resource.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
