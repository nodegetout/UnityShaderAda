const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-macro-replacement-symbols/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['MacroReplacement.shader', 'MacroReplacement.compute', 'MacroReplacement.hlsl',
    'Editor/MacroReplacementSmoke.cs'].map(file =>
    [file, readFileSync(join(__dirname, 'Assets', file))]);

const hostExport = process.env.ADA_MACRO_REPLACEMENT_FIXTURE;
if (hostExport) {
    const selected = resolve(hostExport);
    for (const asset of fixtures) {
        const [file, original] = asset;
        if (file.startsWith('Editor/')) continue;
        const expected = file === 'MacroReplacement.hlsl'
            ? Buffer.from(original.toString('utf8').replace(/\bSOURCE\b/g, 'RENAMED_SOURCE'))
            : original;
        const actual = readFileSync(join(selected, file));
        if (!actual.equals(expected))
            throw new Error('Unexpected VS Code rename changes in ' + file);
        asset[1] = actual;
    }
    console.log('VS Code rename fixture: ' + selected);
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-macro-replacement-symbols-'));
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

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'MacroReplacementSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_MACRO_REPLACEMENT_DEVICE ' + version + ' Metal',
        'UNITY_MACRO_REPLACEMENT_SHADER Before RGBA=17,255,0,255',
        'UNITY_MACRO_REPLACEMENT_SHADER After RGBA=29,255,0,255',
        'UNITY_MACRO_REPLACEMENT_COMPUTE Before value=17',
        'UNITY_MACRO_REPLACEMENT_COMPUTE After value=29',
        'UNITY_MACRO_REPLACEMENT_PASS ' + version,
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
