const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const code = process.env.VSCODE_EXECUTABLE ||
    (process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : 'code');
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const unity = process.env.UNITY_EXECUTABLE;
const version = process.env.UNITY_EDITOR_VERSION || '6000.7.1f1';
const temp = mkdtempSync(join(tmpdir(), 'ada-allman-format-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

function run(executable, args, timeout) {
    const child = spawnSync(executable, args, {env, stdio: 'inherit', timeout});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error(executable + ' exited with ' + (child.status ?? child.signal));
}

try {
    mkdirSync(assets, {recursive: true});
    writeFileSync(join(assets, 'Allman.shader'), [
        'Shader "Hidden/UnityShaderAda/AllmanSmoke" {',
        '  SubShader {',
        '    Tags {',
        '      "RenderType" = "Opaque"',
        '    }',
        '    Pass {',
        '      Name "AllmanSmoke"',
        '      CGPROGRAM',
        '        #pragma vertex Vert',
        '        #pragma fragment Frag',
        '        float4 Vert(float4 position : POSITION) : SV_POSITION {',
        '          return UnityObjectToClipPos(position);',
        '        }',
        '        float4 Frag() : SV_Target { // Color',
        '          return float4(0, 1, 0, 1);',
        '        }',
        '      ENDCG',
        '    }',
        '  }',
        '}',
        '',
    ].join('\r\n'));
    writeFileSync(join(assets, 'Range.hlsl'), [
        'void First() {',
        '  if (selected) {',
        'return;',
        '  }',
        '  if (unselected) {',
        '  }',
        '}',
        '',
    ].join('\r\n'));

    run(code, [
        '--user-data-dir=' + join(temp, 'profile'),
        '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension,
        '--extensionTestsPath=' + join(__dirname, 'allman-format.cjs'),
        project,
    ], 120000);
    if (unity) {
        mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
        mkdirSync(join(project, 'Packages'));
        mkdirSync(join(assets, 'Editor'));
        writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        copyFileSync(join(__dirname, '../../tests/unity-allman-format/AllmanFormatSmoke.cs'),
            join(assets, 'Editor', 'AllmanFormatSmoke.cs'));
        run(unity, ['-batchmode', '-projectPath', project,
            '-executeMethod', 'AllmanFormatSmoke.Run', '-logFile', log], 300000);
        const marker = 'UNITY_ALLMAN_FORMAT_PASS ' + version;
        if (!readFileSync(log, 'utf8').split(/\r?\n/).includes(marker)) {
            throw new Error('Missing Unity verification or version mismatch');
        }
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
