const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-macro-pragma-include/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const cases = {
    Control: '',
    LiteralAware: '#include_with_pragmas "PragmaSettings.hlsl"',
    ObjectAware: '#define HEADER "PragmaSettings.hlsl"\n#include_with_pragmas HEADER',
    StringifiedAware: '#define STRINGIFY(path) #path\n#include_with_pragmas STRINGIFY(PragmaSettings.hlsl)',
    LiteralOrdinary: '#include "PragmaSettings.hlsl"',
    ObjectOrdinary: '#define HEADER "PragmaSettings.hlsl"\n#include HEADER',
    LiteralAngle: '#include <PragmaSettings.hlsl>',
    MacroAngle: '#define HEADER <PragmaSettings.hlsl>\n#include HEADER',
};

function shaderSource(name, directives) {
    return `Shader "Hidden/UnityShaderAda/MacroPragmaInclude/${name}" {
    SubShader {
        Pass {
            Name "ObserveInclude"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma target 3.0
            #pragma vertex vert_img
            #pragma fragment frag
            ${directives}
            #include "UnityCG.cginc"
            #ifndef DECLARED_IN_HEADER
            #define DECLARED_IN_HEADER 0
            #endif
            float4 frag(v2f_img input) : SV_Target {
                #if defined(HEADER_KEYWORD)
                const float keyword = 1;
                #else
                const float keyword = 0;
                #endif
                return float4(SHADER_TARGET / 255.0, DECLARED_IN_HEADER, keyword, 1);
            }
            ENDCG
        }
    }
}
`;
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-macro-pragma-include-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'PragmaIncludeCases.json'), JSON.stringify({names: Object.keys(cases)}));
    writeFileSync(join(assets, 'PragmaSettings.hlsl'), [
        '#pragma target 4.5',
        '#pragma multi_compile_local _ HEADER_KEYWORD',
        '#define DECLARED_IN_HEADER 1',
        '',
    ].join('\n'));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    copyFileSync(join(__dirname, 'PragmaIncludeSmoke.cs'), join(assets, 'Editor', 'PragmaIncludeSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'PragmaIncludeSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['UNITY_MACRO_PRAGMA_INCLUDE_DEVICE ' + version + ' Metal', 'UNITY_MACRO_PRAGMA_INCLUDE_PASS ' + version];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_MACRO_PRAGMA_INCLUDE_CASE ' + name + ' ';
        const rows = lines.filter(line => line.startsWith(prefix));
        const status = 'supported=True pass=0 compiled=True error=False ';
        const forwardsPragmas = name !== 'Control' && (name.endsWith('Aware') || version.startsWith('2022.3.'));
        const result = forwardsPragmas
            ? 'keyword=True off=45,255,0,255 on=45,255,255,255'
            : 'keyword=False off=30,' + (name === 'Control' ? 0 : 255) + ',0,255';
        if (rows.length !== 1 || rows[0] !== prefix + status + result)
            throw new Error('Unexpected result for ' + name + ': ' + rows.join('; '));
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_MACRO_PRAGMA_INCLUDE_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
