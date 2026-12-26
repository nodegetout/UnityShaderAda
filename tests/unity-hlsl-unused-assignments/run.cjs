const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-unused-assignments/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_UNUSED_ASSIGNMENTS_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code quick-fix fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const fixtures = ['UnusedAssignments.shader', 'UnusedAssignments.compute', 'UnusedAssignments.hlsl'].map(file =>
    [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        const original = readFileSync(join(__dirname, 'Assets', file));
        const expected = file === 'UnusedAssignments.hlsl'
            ? Buffer.from(original.toString('utf8').replace('    float selected = 0.125;', '    float selected;')
                .replace('    selected = 0.375;\n', ''))
            : original;
        if (!bytes.equals(expected))
            throw new Error('Unexpected quick-fix changes in ' + file + '. Expected only the redundant initializer and literal assignment to be removed.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-unused-assignments-'));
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
    copyFileSync(join(__dirname, 'UnusedAssignmentsSmoke.cs'), join(assets, 'Editor', 'UnusedAssignmentsSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'UnusedAssignmentsSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_UNUSED_ASSIGNMENTS_SHADER AssignmentA RGBA=0,255,0,255',
        'UNITY_HLSL_UNUSED_ASSIGNMENTS_COMPUTE CSMain values=1,0.5',
        'UNITY_HLSL_UNUSED_ASSIGNMENTS_PASS ' + version,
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
