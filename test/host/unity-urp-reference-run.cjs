const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-urp-reference-'));
const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(join(project, 'Assets'), {recursive: true});
    const shader = (name, program, lines) => [
        `Shader "Fixture/${name}" {`,
        '    SubShader {',
        '        Pass {',
        `            ${program}PROGRAM`,
        ...lines.map(line => '            ' + line),
        `            END${program}`,
        '        }',
        '    }',
        '}',
        '',
    ].join('\n');
    const asset = (name, program, lines) =>
        writeFileSync(join(project, 'Assets', name + '.shader'), shader(name, program, lines));
    const lighting = '#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"';

    // In the isolated host the explicit package path identifies the pipeline; no local Unity installation is needed.
    asset('Builtin', 'CG', [
        '#pragma vertex Vert',
        'float4 Vert(float4 position : POSITION) : SV_POSITION {',
        '    return UnityObjectToClipPos(position.xyz) + _Time.x;',
        '}',
        'float4 Unrelated() { return GetMainLight().color.r; }',
    ]);
    asset('Universal', 'HLSL', [
        lighting,
        '#pragma vertex Vert',
        'float4 Vert(float4 position : POSITION) : SV_POSITION {',
        '    return TransformObjectToHClip(position.xyz) * GetMainLight().color.r;',
        '}',
    ]);
    asset('Unrelated', 'HLSL', [
        '#pragma vertex Vert',
        'float4 Vert(float4 position : POSITION) : SV_POSITION {',
        '    return TransformObjectToHClip(position.xyz) * GetMainLight().color.r;',
        '}',
    ]);
    asset('Shadow', 'HLSL', [
        lighting,
        'float GetMainLight(float localStrength) { return localStrength; }',
        'float Strength() { return GetMainLight(0.5); }',
    ]);
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'unity-urp-reference.cjs'),
        project,
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
