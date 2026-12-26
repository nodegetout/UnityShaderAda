const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-change-signature/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_CHANGE_SIGNATURE_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code Change Signature fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const expectedEdits = {
    'ChangeSignature.shader': [
        'CombineSignature(float(0.25f) /* amount */, float2(0.125f, 0.25f))',
        'CombineSignature(float2(0.125f, 0.25f), float(0.25f) /* amount */)',
    ],
    'ChangeSignature.compute': [
        'CombineSignature(float(0.25f), float2(0.125f, 0.25f))',
        'CombineSignature(float2(0.125f, 0.25f), float(0.25f))',
    ],
    'SignaturePrototype.hlsl': [
        'float CombineSignature(float amount, float2 tint)',
        'float CombineSignature(float2 tint, float amount)',
    ],
    'SignatureDefinition.hlsl': [
        'float CombineSignature(float amount, float2 tint)',
        'float CombineSignature(float2 tint, float amount)',
    ],
};
const fixtures = Object.keys(expectedEdits).map(file => [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        const original = readFileSync(join(__dirname, 'Assets', file), 'utf8');
        const [before, after] = expectedEdits[file];
        if (!original.includes(before) || original.indexOf(before) !== original.lastIndexOf(before))
            throw new Error('Expected a unique signature or call anchor in ' + file);
        const expected = Buffer.from(original.replace(before, after));
        if (!bytes.equals(expected))
            throw new Error('Unexpected signature changes in ' + file + '. Expected only the parameter or argument reorder.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-change-signature-'));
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
    copyFileSync(join(__dirname, 'ChangeSignatureSmoke.cs'), join(assets, 'Editor', 'ChangeSignatureSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ChangeSignatureSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_CHANGE_SIGNATURE_SHADER SignatureA RGBA=0,255,0,255',
        'UNITY_HLSL_CHANGE_SIGNATURE_COMPUTE CSMain value=1',
        'UNITY_HLSL_CHANGE_SIGNATURE_PASS ' + version,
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
