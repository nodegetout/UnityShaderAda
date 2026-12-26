const {spawnSync} = require('node:child_process');
const {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const repository = resolve(__dirname, '../..');
const extension = process.env.ADA_EXTENSION_ROOT || repository;
const code = process.env.VSCODE_EXECUTABLE ||
    (process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : 'code');
const unity = process.argv[2] && resolve(process.argv[2]);
const noUpm = process.argv[3] === '-noUpm';
if ((process.argv[3] && !noUpm) || process.argv.length > 4)
    throw new Error('Usage: node tests/unity-hlsl-builtins/run.cjs [/path/to/Unity [-noUpm]]');
const version = process.env.UNITY_EDITOR_VERSION || '6000.7.1f1';
const temp = mkdtempSync(join(tmpdir(), 'ada-hlsl-builtins-'));
const project = join(temp, 'project');
const log = join(temp, 'Editor.log');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

function run(executable, args, timeout) {
    const child = spawnSync(executable, args, {env, stdio: 'inherit', timeout});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error(executable + ' exited with ' + (child.status ?? child.signal));
}

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    cpSync(join(__dirname, 'Assets'), join(project, 'Assets'), {recursive: true});
    run(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions',
        '--disable-updates',
        '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(repository, 'test/host/hlsl-builtins.cjs'),
        project
    ], 120000);
    if (unity) {
        run(unity, [
            '-batchmode', '-projectPath', project, '-executeMethod', 'HlslBuiltinSmoke.Run', '-logFile', log,
            ...(noUpm ? ['-noUpm'] : [])
        ], 300000);
        const report = readFileSync(log, 'utf8');
        for (const entry of ['BuiltinGood', 'BuiltinFixed', 'BuiltinShadow', 'BuiltinBad']) {
            if (!report.includes('UNITY_HLSL_BUILTINS_CHECK ' + entry)) throw new Error('Missing Unity result: ' + entry);
        }
        if (!report.includes('UNITY_HLSL_BUILTINS_PASS ' + version)) throw new Error('Missing Unity result or version mismatch');
        console.log(report.split(/\r?\n/).filter(line => line.startsWith('UNITY_HLSL_BUILTINS_')).join('\n'));
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
