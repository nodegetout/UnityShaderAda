const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-compiler-pragma-completion/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-compiler-pragma-completion-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const file of ['CompilerPragmas.shader', 'CompilerPragmas.compute'])
        copyFileSync(join(__dirname, file), join(assets, file));
    copyFileSync(join(__dirname, 'CompilerPragmasSmoke.cs'), join(assets, 'Editor', 'CompilerPragmasSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'CompilerPragmasSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_COMPILER_PRAGMAS_DEVICE ' + version + ' Metal',
        'UNITY_COMPILER_PRAGMAS_SHADER OnlyRenderers off RGBA=0,0,255,255',
        'UNITY_COMPILER_PRAGMAS_TARGET OnlyRenderers off SHADER_TARGET=30',
        'UNITY_COMPILER_PRAGMAS_SHADER OnlyRenderers on RGBA=0,255,0,255',
        'UNITY_COMPILER_PRAGMAS_TARGET OnlyRenderers on SHADER_TARGET=45',
        'UNITY_COMPILER_PRAGMAS_SHADER ExcludeGles RGBA=255,0,0,255',
        'UNITY_COMPILER_PRAGMAS_COMPUTE MainKernel value=23',
        'UNITY_COMPILER_PRAGMAS_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_COMPILER_PRAGMAS_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
