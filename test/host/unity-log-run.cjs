const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'unity-shader-log-host-'));
const root = path.resolve(__dirname, '../..');
const [projectArg, logArg] = process.argv.slice(2);
const project = projectArg ? path.resolve(projectArg) : path.join(temp, 'fixture');
const log = logArg ? path.resolve(logArg) : path.join(temp, 'Editor.log');
const mismatch = path.join(temp, 'OtherEditor.log');

try {
    if (!projectArg) {
        fs.mkdirSync(path.join(project, 'ProjectSettings'), {recursive: true});
        fs.mkdirSync(path.join(project, 'Assets'), {recursive: true});
        fs.writeFileSync(path.join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 7000.0.0b2\n');
        fs.copyFileSync(path.join(root, 'tests/unity-surface-import/Assets/Smoke.shader'), path.join(project, 'Assets/Smoke.shader'));
    }
    if (!logArg) {
        const shader = path.join(project, 'Assets/Smoke.shader');
        const other = path.join(temp, 'Escape.shader');
        fs.copyFileSync(shader, other);
        fs.symlinkSync(other, path.join(project, 'Assets/Escape.shader'));
        fs.writeFileSync(log, [
            'Successfully changed project path to: ' + project,
            "Shader error in 'Smoke': Surface shaders are no longer supported. at Assets/Smoke.shader(6,3)",
            "Shader warning in 'Smoke': unrelated at " + other + '(6,3)',
            "Shader warning in 'Smoke': symlink escape at Assets/Escape.shader(6,3)",
            "Shader warning in 'Smoke': traversal escape at Assets/../../Escape.shader(6,3)",
            "Shader error in 'Smoke': Surface shaders are no longer supported. at Assets/Smoke.shader(6,3)",
        ].join('\n'));
    }
    fs.writeFileSync(mismatch, [
        'Successfully changed project path to: ' + temp,
        "Shader error in 'Wrong Project': unrelated at Assets/Smoke.shader(6)",
    ].join('\n'));

    const environment = {...process.env, ADA_UNITY_COMPILER_LOG: log, ADA_UNITY_OTHER_LOG: mismatch,
        ADA_UNITY_REAL_COMPILER_LOG: logArg ? '1' : '0'};
    delete environment.ELECTRON_RUN_AS_NODE;
    const code = environment.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const child = spawnSync(code, [
        '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
        '--disable-updates', '--disable-extensions', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + (environment.ADA_EXTENSION_ROOT || root),
        '--extensionTestsPath=' + path.join(__dirname, 'unity-log.cjs'), project
    ], {env: environment, stdio: 'inherit', timeout: 120000});
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
} finally {
    fs.rmSync(temp, {recursive: true, force: true, maxRetries: 3});
}
