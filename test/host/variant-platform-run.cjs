const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const temp = mkdtempSync(join(tmpdir(), 'ada-variant-platform-'));
const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(join(project, 'Assets'), {recursive: true});
    writeFileSync(join(project, 'Assets', 'VariantPlatform.shader'), [
        'Shader "Fixture/VariantPlatform" {',
        '    SubShader {',
        '        Pass {',
        '            HLSLPROGRAM',
        '            #if defined(SHADER_API_DESKTOP) && !defined(SHADER_API_MOBILE)',
        '            float PlatformValue() { return 1; }',
        '            #elif defined(SHADER_API_MOBILE) && !defined(SHADER_API_DESKTOP)',
        '            float PlatformValue() { return 2; }',
        '            #else',
        '            float PlatformValue() { return 3; }',
        '            #endif',
        '            #if defined(SHADER_API_METAL)',
        '            float GraphicsValue() { return 4; }',
        '            #else',
        '            float GraphicsValue() { return 5; }',
        '            #endif',
        '            #if defined(SHADER_STAGE_GEOMETRY)',
        '            float StageValue() { return 6; }',
        '            #elif defined(SHADER_STAGE_HULL)',
        '            float StageValue() { return 7; }',
        '            #elif defined(SHADER_STAGE_DOMAIN)',
        '            float StageValue() { return 8; }',
        '            #else',
        '            float StageValue() { return 9; }',
        '            #endif',
        '            float Evaluate() { return PlatformValue() + GraphicsValue() + StageValue(); }',
        '            ENDHLSL',
        '        }',
        '    }',
        '}',
        '',
    ].join('\n'));
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'variant-platform.cjs'),
        project,
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
