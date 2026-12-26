const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-remove-parameter/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_REMOVE_PARAMETER_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code Remove Parameter fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const expectedEdits = {
    'RemoveParameter.shader': [
        'AdjustEnergy(float(0.75f), float(0.25f) /* spare */)',
        'AdjustEnergy(float(0.75f))',
    ],
    'RemoveParameter.compute': null,
    'ParameterPrototype.hlsl': [
        'float AdjustEnergy(float value, float spare = 0.25f);',
        'float AdjustEnergy(float value);',
    ],
    'ParameterDefinition.hlsl': [
        'float AdjustEnergy(float value, float spare)',
        'float AdjustEnergy(float value)',
    ],
};
const fixtures = Object.keys(expectedEdits).map(file => [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        let expected = readFileSync(join(__dirname, 'Assets', file), 'utf8');
        const edit = expectedEdits[file];
        if (edit) {
            const [before, after] = edit;
            if (!expected.includes(before) || expected.indexOf(before) !== expected.lastIndexOf(before))
                throw new Error('Expected a unique signature or call anchor in ' + file);
            expected = expected.replace(before, after);
        }
        if (!bytes.equals(Buffer.from(expected)))
            throw new Error('Unexpected signature changes in ' + file + '. Expected only the explicit spare parameter or argument to be removed.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-remove-parameter-'));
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
    copyFileSync(join(__dirname, 'RemoveParameterSmoke.cs'), join(assets, 'Editor', 'RemoveParameterSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'RemoveParameterSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_REMOVE_PARAMETER_SHADER RemoveA RGBA=0,255,0,255',
        'UNITY_HLSL_REMOVE_PARAMETER_COMPUTE CSMain value=1',
        'UNITY_HLSL_REMOVE_PARAMETER_PASS ' + version,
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
