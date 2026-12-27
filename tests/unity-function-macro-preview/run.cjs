const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-function-macro-preview/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['FunctionMacros.shader', 'FunctionMacros.compute', 'FunctionPredicates.hlsl'].map(file =>
    [file, readFileSync(join(__dirname, 'Assets', file))]);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-function-macro-preview-'));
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
    copyFileSync(join(__dirname, 'FunctionMacroSmoke.cs'), join(assets, 'Editor', 'FunctionMacroSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'FunctionMacroSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_FUNCTION_MACRO_DEVICE ' + version + ' Metal',
        'UNITY_FUNCTION_MACRO_SHADER MACRO_FEATURE=0 RGBA=11,255,0,255',
        'UNITY_FUNCTION_MACRO_SHADER MACRO_FEATURE=1 RGBA=31,255,0,255',
        'UNITY_FUNCTION_MACRO_COMPUTE LowLevel value=11',
        'UNITY_FUNCTION_MACRO_COMPUTE HighLevel value=31',
        'UNITY_FUNCTION_MACRO_PASS ' + version,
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
