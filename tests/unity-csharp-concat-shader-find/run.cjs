const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-csharp-concat-shader-find/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['ConcatBefore.shader', 'ConcatAfter.shader',
    'Editor/BeforeLookup.cs', 'Editor/AfterLookup.cs', 'Editor/ConcatShaderFindSmoke.cs'].map(file =>
    [file, readFileSync(join(__dirname, 'Assets', file))]);

const hostExport = process.env.ADA_CONCAT_SHADER_FIND_FIXTURE;
if (hostExport) {
    const selected = resolve(hostExport);
    fixtures.push(['NameSource.shader', readFileSync(join(selected, 'NameSource.shader'))]);
    fixtures.push(['Editor/ShaderLookup.cs', readFileSync(join(selected, 'ShaderLookup.cs'))]);
    console.log('VS Code rename fixture: ' + selected);
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-csharp-concat-shader-find-'));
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
        '-executeMethod', 'ConcatShaderFindSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_CONCAT_SHADER_FIND_CASE Hidden/UnityShaderAda/ConcatBefore Assets/ConcatBefore.shader',
        'UNITY_CONCAT_SHADER_FIND_CASE Hidden/UnityShaderAda/ConcatAfter Assets/ConcatAfter.shader',
    ];
    if (hostExport) {
        expected.push('UNITY_CONCAT_SHADER_FIND_HOST First Hidden/UnityShaderLab/ConcatAfter Assets/NameSource.shader');
        expected.push('UNITY_CONCAT_SHADER_FIND_HOST Second Hidden/UnityShaderLab/ConcatAfter Assets/NameSource.shader');
    }
    expected.push('UNITY_CONCAT_SHADER_FIND_PASS ' + version);
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
