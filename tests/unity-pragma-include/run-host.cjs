const {spawnSync} = require('node:child_process');
const {cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const repository = resolve(__dirname, '../..');
const extension = resolve(process.env.ADA_EXTENSION_ROOT || repository);
const code = process.env.VSCODE_EXECUTABLE ||
    (process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : 'code');
const temp = mkdtempSync(join(tmpdir(), 'ada-pragma-include-'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;
const version = env.UNITY_EDITOR_VERSION || '6000.7.1f1';

try {
    cpSync(join(__dirname, 'Assets'), join(project, 'Assets'), {recursive: true});
    mkdirSync(join(project, 'ProjectSettings'));
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(repository, 'test/host/pragma-include.cjs'),
        project
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
