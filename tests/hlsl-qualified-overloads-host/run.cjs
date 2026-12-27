const {copyFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, readdirSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const version = process.env.ADA_UNITY_VERSION || '6000.7.1f1';
    if (!/^\d+\.\d+\.\d+[abfp]\d+$/.test(version)) throw new Error('Invalid Unity fixture version: ' + version);
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const output = process.env.ADA_HLSL_QUALIFIED_OVERLOAD_OUTPUT;
    const editorIncludes = process.env.ADA_UNITY_EDITOR_INCLUDES;
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-qualified-overloads-')));
    try {
        cpSync(join(__dirname, '../unity-hlsl-qualified-overloads/Assets'), join(workspace, 'Assets'), {recursive: true});
        copyFileSync(join(__dirname, 'Assets', 'OverloadAmbiguous.hlsl'),
            join(workspace, 'Assets', 'OverloadAmbiguous.hlsl'));
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        if (editorIncludes) {
            const settings = {'unityShaderAda.editorIncludes': realpathSync(editorIncludes)};
            mkdirSync(join(workspace, '.vscode'));
            writeFileSync(join(workspace, '.vscode', 'settings.json'), JSON.stringify(settings, null, 2) + '\n');
        }
        if (output && readdirSync(output).length) throw new Error('Expected an empty export directory');
        await runLiveHost(workspace, 'hlsl-qualified-overloads.cjs', extension);
        if (output) {
            for (const name of ['QualifiedOverloads.shader', 'QualifiedOverloads.compute', 'QualifiedOverloads.hlsl'])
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
