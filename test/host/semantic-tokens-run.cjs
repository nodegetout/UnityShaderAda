const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const temp = mkdtempSync(join(tmpdir(), 'ada-hlsl-semantic-'));
const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const project = join(temp, 'project');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

try {
    mkdirSync(join(project, 'Assets'), {recursive: true});
    writeFileSync(join(project, 'Assets', 'Semantic.shader'), [
        'Shader "Fixture/saturate/SV_Position" {',
        '    SubShader {',
        '        Tags { "dot" = "_Time" }',
        '        Pass {',
        '            Name "Shadowed"',
        '            HLSLPROGRAM',
        '            #pragma fragment Shadowed',
        '            #define saturate(x) (x)',
        '            #define UNITY_MATRIX_MVP CustomTransform',
        '            float dot(float x, float y) { return x + y; }',
        '            float4 Shadowed(float4 position : SV_Position) : SV_Target0 {',
        '                float amount = saturate(_Time.x) + dot(2.0, 3.0);',
        '                float4 projected = mul(UNITY_MATRIX_MVP, position);',
        '                /* 🌈 dot() _Time */ return lerp(projected, position, amount);',
        '            }',
        '            ENDHLSL',
        '        }',
        '        Pass {',
        '            Name "Library"',
        '            HLSLPROGRAM',
        '            #pragma fragment Library',
        '            float4 Library(float4 position : SV_Position) : SV_Target0 {',
        '                const string ignored = "lerp(x,y,s) _Time";',
        '                // saturate(_Time.x);',
        '                float amount = saturate(_Time.y) + dot(position.xyz, position.xyz);',
        '                /* 🧪 */ return mul(UNITY_MATRIX_MVP, position) * amount;',
        '            }',
        '            ENDHLSL',
        '        }',
        '    }',
        '}',
        '',
    ].join('\r\n'));
    writeFileSync(join(project, 'Assets', 'Kernel.compute'), [
        '#pragma kernel Main',
        '[numthreads(1, 1, 1)]',
        'void Main(uint3 index : SV_DispatchThreadID) {',
        '    const float value = saturate(index.x + _Time.x);',
        '}',
        '',
    ].join('\n'));
    const result = spawnSync(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'semantic-tokens.cjs'),
        project,
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    rmSync(temp, {recursive: true, force: true});
}
