const {spawnSync} = require('node:child_process');
const {mkdtempSync, mkdirSync, copyFileSync, existsSync, readFileSync, writeFileSync, rmSync} = require('node:fs');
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
    const unity = env.ADA_REFACTOR_UNITY;
    if (unity) {
        env.ADA_REFACTOR_TEST = '1';
        mkdirSync(path.join(project, 'Assets', 'Editor'));
        mkdirSync(path.join(project, 'Packages'));
        copyFileSync(path.join(repo, 'tests/unity-shader-find/Assets/Editor/ShaderNameSmoke.cs'),
            path.join(project, 'Assets/Editor/ShaderNameSmoke.cs'));
        writeFileSync(path.join(project, 'Packages/manifest.json'), '{"dependencies":{}}');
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
    if (process.exitCode === 0 && unity) {
        const log = path.join(temp, 'Editor.log');
        const editor = spawnSync(unity, ['-batchmode', '-quit', '-projectPath', project,
            '-executeMethod', 'ShaderNameSmoke.Run', '-logFile', log],
            {env: {...env, ADA_EXPECT_PASS_NAME: 'DEPTHONLY'}, stdio: 'inherit', timeout: 180000});
        if (editor.error) throw editor.error;
        const results = existsSync(log) ? readFileSync(log, 'utf8') : '';
        if (editor.status !== 0 || !results.includes('UNITY_SHADER_FIND_PASS Hidden/UnityShaderAda/NameSourceRenamed DEPTHONLY')) {
            console.error(results.split('\n').slice(-70).join('\n'));
            process.exitCode = 1;
        } else {
            console.log('ADA_CHECK Unity compiled the Pass renamed by the extension to DEPTHONLY and resolved the new Shader.Find name');
        }
    }
} finally {
    rmSync(temp, {recursive: true, force: true});
}
