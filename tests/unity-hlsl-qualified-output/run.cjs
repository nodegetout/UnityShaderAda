const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-qualified-output/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const hostExport = process.env.ADA_HLSL_QUALIFIED_OUTPUT_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const fixtures = ['QualifiedOutput.shader', 'QualifiedOutput.compute', 'QualifiedOutput.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const actual = readFileSync(join(selected, file));
    const source = baseline.toString('utf8');
    const expected = file.endsWith('.hlsl')
        ? source.replace('float Choose(out float2 outputValue)', 'float RenamedChoose(out float2 outputValue)')
        : source.replace('First::Choose(outputValue)', 'First::RenamedChoose(outputValue)')
            .replace('First::Choose(swizzleValue.yz)', 'First::RenamedChoose(swizzleValue.yz)');
    if (!actual.equals(Buffer.from(expected))) throw new Error('Unexpected VS Code rename bytes in ' + file);
    return [file, actual];
});
const editorScript = 'Editor/QualifiedOutputSmoke.cs';
fixtures.push([editorScript, readFileSync(join(__dirname, 'Assets', editorScript))]);
if (selected) console.log('Verified VS Code output overload rename: ' + selected);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-qualified-output-'));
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
        '-executeMethod', 'QualifiedOutputSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_QUALIFIED_OUTPUT_SHADER OutputSelection RGBA=11,29,43,58',
        'UNITY_QUALIFIED_OUTPUT_COMPUTE ObserveOutput values=11,29,43,58',
        'UNITY_QUALIFIED_OUTPUT_PASS ' + version + ' Metal',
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
