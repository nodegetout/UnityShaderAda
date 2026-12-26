const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-extract-local/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_EXTRACT_LOCAL_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code extract fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const fixtures = ['ExtractLocal.shader', 'ExtractLocal.compute', 'ExtractLocal.hlsl'].map(file =>
    [file, readFileSync(join(fixtureDirectory, file))]);
if (selected) {
    for (const [file, bytes] of fixtures) {
        const original = readFileSync(join(__dirname, 'Assets', file));
        const expected = file === 'ExtractLocal.hlsl'
            ? Buffer.from(original.toString('utf8')
                .replace('    float first = inputValue + 0.25f;\n    float second = inputValue + 0.25f;',
                    '    const float extractedValue = inputValue + 0.25f;\n' +
                    '    float first = extractedValue;\n    float second = extractedValue;')
                .replace('    return first + second + Choose((uint)(1.75f));',
                    '    const uint extractedValue2 = (uint)(1.75f);\n' +
                    '    return first + second + Choose(extractedValue2);'))
            : original;
        if (!bytes.equals(expected))
            throw new Error('Unexpected extraction changes in ' + file + '. Expected only the two typed extractions.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-extract-local-'));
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
    copyFileSync(join(__dirname, 'ExtractLocalSmoke.cs'), join(assets, 'Editor', 'ExtractLocalSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ExtractLocalSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_EXTRACT_LOCAL_SHADER ExtractA RGBA=0,255,0,255',
        'UNITY_HLSL_EXTRACT_LOCAL_COMPUTE CSMain value=1',
        'UNITY_HLSL_EXTRACT_LOCAL_PASS ' + version,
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
