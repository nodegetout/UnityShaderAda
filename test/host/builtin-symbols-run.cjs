const {spawnSync} = require('node:child_process');
const {existsSync, mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const project = resolve(process.argv[2] || '/Volumes/Workshop/UnityProjects/BuiltinExample');
const extension = resolve(process.argv[3] || join(__dirname, '../..'));
const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
if (!existsSync(join(project, 'Assets/PlanarReflection/PlanarReflectionTest.shader'))) {
    throw new Error('BuiltinExample fixture shader was not found at ' + project);
}
const temp = mkdtempSync(join(tmpdir(), 'ada-builtin-symbols-'));
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    const child = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions',
        '--disable-updates',
        '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'builtin-symbols.cjs'),
        project
    ], {env, stdio: 'inherit', timeout: 120000});
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
