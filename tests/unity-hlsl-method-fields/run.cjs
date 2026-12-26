const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-method-fields/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_METHOD_FIELDS_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code rename fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const fixtures = ['MethodFields.shader', 'MethodFields.hlsl'].map(file =>
    readFileSync(join(fixtureDirectory, file)));
if (selected) {
    const expectedShader = readFileSync(join(__dirname, 'Assets', 'MethodFields.shader'), 'utf8')
        .replaceAll('payload.tone', 'payload.renamedTone');
    const expectedInclude = readFileSync(join(__dirname, 'Assets', 'MethodFields.hlsl'), 'utf8')
        .replace('float tone;', 'float renamedTone;')
        .replace('return tone * scale + weight;', 'return renamedTone * scale + weight;')
        .replace('float baseTone = tone;', 'float baseTone = renamedTone;')
        .replace('return baseTone + tone;', 'return baseTone + renamedTone;');
    if (!fixtures[0].equals(Buffer.from(expectedShader)) || !fixtures[1].equals(Buffer.from(expectedInclude)))
        throw new Error('Expected the exact renamedTone field edits with the shadowed names preserved.');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-method-fields-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    const [shader, include] = fixtures;
    writeFileSync(join(assets, 'MethodFields.shader'), shader);
    writeFileSync(join(assets, 'MethodFields.hlsl'), include);
    copyFileSync(join(__dirname, 'MethodFieldsSmoke.cs'), join(assets, 'Editor', 'MethodFieldsSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'MethodFieldsSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['MethodA', 'MethodB'].map(name => `UNITY_HLSL_METHOD_FIELDS_CHECK ${name}`);
    expected.push(`UNITY_HLSL_METHOD_FIELDS_PASS ${version}`);
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
