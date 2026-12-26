const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const temp = mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ada-compute-'));
const code = process.env.VSCODE_EXECUTABLE ||
    (process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : 'code');
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(join(project, 'Assets'), {recursive: true});
    writeFileSync(join(project, 'Assets', 'KernelContext.compute'), [
        '#pragma kernel KernelA KERNEL_A',
        '#pragma kernel KernelB KERNEL_B=2',
        '#pragma multi_compile_local _ FEATURE_ON',
        'RWStructuredBuffer<float> Output;',
        '#if defined(KERNEL_A)',
        'float KernelValue() { return 1; }',
        '#elif KERNEL_B == 2',
        'float KernelValue() { return 2; }',
        '#else',
        'float KernelValue() { return 3; }',
        '#endif',
        '#if defined(FEATURE_ON)',
        'float FeatureValue() { return 4; }',
        '#else',
        'float FeatureValue() { return 5; }',
        '#endif',
        '[numthreads(1, 1, 1)]',
        'void KernelA(uint3 id : SV_DispatchThreadID) {',
        '    Output[id.x] = KernelValue() + FeatureValue();',
        '}',
        '[numthreads(1, 1, 1)]',
        'void KernelB(uint3 id : SV_DispatchThreadID) {',
        '    Output[id.x] = KernelValue() + FeatureValue();',
        '}',
        '',
    ].join('\n'));
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'compute-kernel-context.cjs'),
        project,
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
