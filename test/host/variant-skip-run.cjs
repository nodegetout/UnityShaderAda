const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const temp = mkdtempSync(join(tmpdir(), 'ada-variant-skip-'));
const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(join(project, 'Assets'), {recursive: true});
    writeFileSync(join(project, 'Assets', 'VariantSkip.shader'), [
        'Shader "Fixture/VariantSkip" {',
        '    SubShader {',
        '        Pass {',
        '            Name "Strip"',
        '            HLSLPROGRAM',
        '            #pragma multi_compile_local _ KEEP CUT',
        '            #pragma multi_compile_local FULL',
        '            #include_with_pragmas "Skip.hlsl"',
        '            #include "Shared.hlsl"',
        '            ENDHLSL',
        '        }',
        '        Pass {',
        '            Name "Unfiltered"',
        '            HLSLPROGRAM',
        '            #pragma multi_compile_local _ KEEP CUT',
        '            #pragma multi_compile_local FULL',
        '            #include "Shared.hlsl"',
        '            ENDHLSL',
        '        }',
        '    }',
        '}',
        '',
    ].join('\n'));
    writeFileSync(join(project, 'Assets', 'Skip.hlsl'), '#pragma skip_variants CUT FULL\n');
    writeFileSync(join(project, 'Assets', 'Shared.hlsl'), [
        '#if defined(CUT)',
        'float Mode() { return 1; }',
        '#elif defined(KEEP)',
        'float Mode() { return 2; }',
        '#else',
        'float Mode() { return 3; }',
        '#endif',
        '#if defined(FULL)',
        'float Required() { return 4; }',
        '#else',
        'float Required() { return 5; }',
        '#endif',
        'float Check() { return Mode() + Required(); }',
        '',
    ].join('\n'));
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'variant-skip.cjs'),
        project,
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
