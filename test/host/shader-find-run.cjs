const {spawnSync} = require('node:child_process');
const {mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');

const temp = mkdtempSync(path.join(tmpdir(), 'ada-find-'));
const repo = path.resolve(__dirname, '../..');
const project = path.join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(path.join(project, 'Assets'), {recursive: true});
    mkdirSync(path.join(project, 'ProjectSettings'));
    writeFileSync(path.join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
    for (const name of ['NameSource.shader', 'Consumer.shader', 'ShaderLookup.cs']) {
        copyFileSync(path.join(repo, 'tests/unity-shader-find/Assets', name), path.join(project, 'Assets', name));
    }
    const code = env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const child = spawnSync(code, [
        '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
        '--disable-updates', '--disable-extensions', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + (env.ADA_EXTENSION_ROOT || repo),
        '--extensionTestsPath=' + path.join(__dirname, env.ADA_REFACTOR_TEST ? 'shader-refactor.cjs' : 'shader-find.cjs'),
        project
    ], {env, stdio: 'inherit', timeout: 120000});
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
