const {spawnSync} = require('node:child_process');
const {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

if (process.argv.length !== 3) throw new Error('Usage: node tests/unity-cbuffer-format/run.cjs /path/to/Unity');

const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
const code = process.env.VSCODE_EXECUTABLE ||
    (process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : 'code');
const unity = resolve(process.argv[2]);
const version = process.env.UNITY_EDITOR_VERSION || '6000.7.1f1';
const temp = mkdtempSync(join(tmpdir(), 'ada-unity-cbuffer-'));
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
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, '../../test/host/unity-cbuffer-format.cjs'),
        project
    ], 120000);
    run(unity, ['-batchmode', '-projectPath', project,
        '-executeMethod', 'CBufferFormatSmoke.Run', '-logFile', log], 300000);
    const marker = 'UNITY_CBUFFER_FORMAT_PASS ' + version;
    if (!readFileSync(log, 'utf8').split(/\r?\n/).includes(marker)) {
        throw new Error('Missing Unity verification or version mismatch');
    }
    console.log(marker);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
