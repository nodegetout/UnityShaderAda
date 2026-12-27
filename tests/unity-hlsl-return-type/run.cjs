const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-return-type/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_RETURN_TYPE_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code Change Return Type fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const scalarCalls = [
    ['ReturnEnergy(int(1))', '((int)(ReturnEnergy(int(1))))'],
    ['ReturnEnergy(int(-2))', '((int)(ReturnEnergy(int(-2))))'],
];
const signature = ['int ReturnEnergy(int amount)', 'float ReturnEnergy(int amount)'];
const expectedEdits = {
    'ChangeReturnType.shader': scalarCalls,
    'ChangeReturnType.compute': scalarCalls,
    'ReturnPrototype.hlsl': [signature],
    'ReturnDefinition.hlsl': [
        signature,
        ['return float(amount) + 0.75f;', 'return (float)(int)(float(amount) + 0.75f);'],
        ['return float(-amount) + 0.5f;', 'return (float)(int)(float(-amount) + 0.5f);'],
    ],
};
const fixtures = Object.keys(expectedEdits).map(file => [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        let expected = readFileSync(join(__dirname, 'Assets', file), 'utf8');
        for (const [before, after] of expectedEdits[file]) {
            if (!expected.includes(before) || expected.indexOf(before) !== expected.lastIndexOf(before))
                throw new Error('Expected a unique signature or call anchor in ' + file);
            expected = expected.replace(before, after);
        }
        if (!bytes.equals(Buffer.from(expected)))
            throw new Error('Unexpected type migration changes in ' + file + '. Expected only the return type, wrapped return expressions, and scalar call result casts.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-return-type-'));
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
    copyFileSync(join(__dirname, 'ChangeReturnTypeSmoke.cs'), join(assets, 'Editor', 'ChangeReturnTypeSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ChangeReturnTypeSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_RETURN_TYPE_SHADER ReturnTypeA RGBA=0,255,0,255',
        'UNITY_HLSL_RETURN_TYPE_COMPUTE CSMain value=1',
        'UNITY_HLSL_RETURN_TYPE_PASS ' + version,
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
