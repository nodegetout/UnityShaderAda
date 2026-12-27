const {spawnSync} = require('node:child_process');
const {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {dirname, join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-custom-include-paths/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_CUSTOM_INCLUDE_FIXTURE;
const originalDirectory = join(__dirname, 'Assets');
const root = selected ? resolve(selected) : originalDirectory;
const fixtureDirectory = selected && existsSync(join(root, 'Assets', 'CustomIncludePaths.shader')) ? join(root, 'Assets') : root;
console.log((selected ? 'VS Code custom include fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const files = ['CustomIncludePaths.shader', 'FallbackPrimary/Shared/Feature.hlsl', 'FallbackSecondary/Shared/Feature.hlsl'];
const fixtures = files.map(file => {
    const bytes = readFileSync(join(fixtureDirectory, file));
    if (selected && !bytes.equals(readFileSync(join(originalDirectory, file))))
        throw new Error('Unexpected changes in the exported include fixture: ' + file);
    return [file, bytes];
});

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-custom-include-paths-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, bytes] of fixtures) {
        const destination = join(assets, file);
        mkdirSync(dirname(destination), {recursive: true});
        writeFileSync(destination, bytes);
    }
    // Unity's import validation also resolves the short include. Stage a magenta decoy
    // only in the disposable project, so the green Metal pixel still proves the direct path.
    mkdirSync(join(assets, 'Shared'), {recursive: true});
    copyFileSync(join(assets, 'FallbackSecondary', 'Shared', 'Feature.hlsl'), join(assets, 'Shared', 'Feature.hlsl'));
    copyFileSync(join(__dirname, 'CustomIncludeSmoke.cs'), join(assets, 'Editor', 'CustomIncludeSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'CustomIncludeSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_CUSTOM_INCLUDE_PATHS_DEVICE ' + version + ' Metal',
        'UNITY_CUSTOM_INCLUDE_PATHS_SHADER CustomInclude RGBA=0,255,0,255',
        'UNITY_CUSTOM_INCLUDE_PATHS_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
