const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-inline-local/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_INLINE_LOCAL_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code inline fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const fixtures = ['InlineLocal.shader', 'InlineLocal.compute', 'InlineLocal.hlsl'].map(file =>
    [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        const original = readFileSync(join(__dirname, 'Assets', file));
        const gain = '((float)((inputValue + 0.25) * (2.0 - 1.0)))';
        const expected = file === 'InlineLocal.hlsl'
            ? Buffer.from(original.toString('utf8')
                .replace('    const float gain = (inputValue + 0.25) * (2.0 - 1.0);\n', '')
                .replace('    uint lane = 1.75;\n', '')
                .replace('return gain + gain + Choose(lane) + control * stored;',
                    'return ' + gain + ' + ' + gain + ' + Choose(((uint)(1.75))) + control * stored;'))
            : original;
        if (!bytes.equals(expected))
            throw new Error('Unexpected inline changes in ' + file + '. Expected only the typed gain and lane inlines.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-inline-local-'));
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
    copyFileSync(join(__dirname, 'InlineLocalSmoke.cs'), join(assets, 'Editor', 'InlineLocalSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'InlineLocalSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_INLINE_LOCAL_SHADER InlineA RGBA=0,255,0,255',
        'UNITY_HLSL_INLINE_LOCAL_COMPUTE CSMain value=1',
        'UNITY_HLSL_INLINE_LOCAL_PASS ' + version,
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
