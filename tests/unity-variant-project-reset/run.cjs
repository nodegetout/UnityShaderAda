const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-variant-project-reset/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_PROJECT_RESET_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code Project Reset fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const fixtures = ['VariantBranchLens.shader', 'BranchLensShared.hlsl', 'ResetKeywords.compute'].map(file =>
    [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        if (!bytes.equals(readFileSync(join(__dirname, 'Assets', file))))
            throw new Error('Unexpected source changes in the Project Reset fixture: ' + file);
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-variant-project-reset-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, bytes] of fixtures) writeFileSync(join(assets, file), bytes);
    copyFileSync(join(__dirname, 'ProjectResetSmoke.cs'), join(assets, 'Editor', 'ProjectResetSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ProjectResetSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_PROJECT_RESET_DEVICE ' + version + ' Metal',
        'UNITY_PROJECT_RESET_SHADER LensA FEATURE_ON=0 RGBA=0,0,255,255',
        'UNITY_PROJECT_RESET_SHADER LensA FEATURE_ON=1 RGBA=255,255,0,255',
        'UNITY_PROJECT_RESET_SHADER LensB FEATURE_ON=0 RGBA=255,0,255,255',
        'UNITY_PROJECT_RESET_SHADER LensB FEATURE_ON=1 RGBA=0,255,255,255',
        'UNITY_PROJECT_RESET_COMPUTE ResetFirst RESET_FEATURE=0 value=17',
        'UNITY_PROJECT_RESET_COMPUTE ResetFirst RESET_FEATURE=1 value=117',
        'UNITY_PROJECT_RESET_COMPUTE ResetSecond RESET_FEATURE=0 value=29',
        'UNITY_PROJECT_RESET_COMPUTE ResetSecond RESET_FEATURE=1 value=129',
        'UNITY_PROJECT_RESET_PASS ' + version,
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
