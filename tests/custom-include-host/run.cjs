const {cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {dirname, join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_CUSTOM_INCLUDE_OUTPUT && realpathSync(process.env.ADA_CUSTOM_INCLUDE_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-custom-include-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const write = (root, relative, text) => {
        const path = join(root, relative);
        mkdirSync(dirname(path), {recursive: true});
        writeFileSync(path, text);
    };

    try {
        const fixture = join(__dirname, '../unity-custom-include-paths/Assets');
        for (const name of ['ProjectA', 'ProjectB']) {
            const project = join(workspace, name);
            cpSync(fixture, join(project, 'Assets'), {recursive: true});
            write(project, 'ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 6000.7.1f1\n');
            write(project, 'Packages/manifest.json', '{"dependencies":{}}\n');
            write(project, 'Assets/UnityCG.cginc', '// Isolated host include; Unity uses its editor include in the native probe.\n');
            write(project, '.vscode/settings.json', JSON.stringify({
                'unityShaderAda.includeSearchPaths': ['Assets/FallbackPrimary', 'Assets/FallbackSecondary']
            }) + '\n');
        }

        const a = join(workspace, 'ProjectA');
        write(a, 'Assets/Local/LocalProbe.hlsl', '#include "Shared/Feature.hlsl"\nfloat ReadLocal() { return LocalFeature(); }\n');
        write(a, 'Assets/Local/Shared/Feature.hlsl', 'float LocalFeature() { return 0.5; }\n');
        write(a, 'Assets/Restricted/Deep/Excluded.hlsl', [
            '#include "Assets/Fake/OnlyAsset.hlsl"',
            '#include "Packages/com.example.only/OnlyPackage.hlsl"',
            '#include "../OnlyParent.hlsl"',
            '',
        ].join('\n'));
        write(a, 'Assets/FallbackPrimary/Assets/Fake/OnlyAsset.hlsl', 'float OnlyAsset() { return 1; }\n');
        write(a, 'Assets/FallbackPrimary/Packages/com.example.only/OnlyPackage.hlsl', 'float OnlyPackage() { return 1; }\n');
        write(a, 'Assets/OnlyParent.hlsl', 'float OnlyParent() { return 1; }\n');

        const multiRoot = 'IncludeSearch.code-workspace';
        write(workspace, multiRoot, JSON.stringify({folders: [{path: 'ProjectA'}, {path: 'ProjectB'}]}) + '\n');
        await runLiveHost(join(workspace, multiRoot), 'custom-include-paths.cjs', extension);
        if (output) {
            for (const name of ['CustomIncludePaths.shader',
                'FallbackPrimary/Shared/Feature.hlsl', 'FallbackSecondary/Shared/Feature.hlsl']) {
                const path = join(output, name);
                mkdirSync(dirname(path), {recursive: true});
                cpSync(join(a, 'Assets', name), path);
            }
            console.log('Unchanged custom include fixture exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
