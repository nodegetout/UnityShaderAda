const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-shader-target-preview/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const target30 = '#pragma target 3.0';
const target45 = '#pragma target 4.5';
const integers = '#pragma require integers';
const computeRequirement = '#pragma require compute';
const highKeyword = '#pragma multi_compile_local _ HIGH';
const lowKeyword = '#pragma multi_compile_local _ LOW';
const lowBase = [target30, highKeyword, '#pragma target 4.5 HIGH'].join('\n');
const highBase = [target45, lowKeyword, '#pragma target 3.0 LOW'].join('\n');
const orKeywords = [target30, '#pragma multi_compile_local _ ONE', '#pragma multi_compile_local _ TWO',
    '#pragma target 4.5 ONE TWO'].join('\n');
const conditionalMacro = number =>
    [target30, '#define TGT_ON ' + number, '#if TGT_ON', target45, '#endif'].join('\n');

const graphics = (name, directives = '', keywords = [], required = false) => ({name, directives, keywords, required});
const compute = (name, directives = '') => ({name, directives, compute: true, keywords: []});
const cases = [
    graphics('GraphicsPlain', '', [], true),
    graphics('GraphicsTarget20', '#pragma target 2.0'),
    graphics('GraphicsTarget30', target30, [], true),
    graphics('GraphicsTarget35', '#pragma target 3.5', [], true),
    graphics('GraphicsTarget40', '#pragma target 4.0', [], true),
    graphics('GraphicsTarget50', '#pragma target 5.0', [], true),
    graphics('GraphicsTarget46', '#pragma target 4.6'),
    graphics('GraphicsConditional50Off', target45 + '\n#pragma target 5.0 HIGHER\n#pragma multi_compile_local _ HIGHER', [], true),
    graphics('GraphicsConditional50On', target45 + '\n#pragma target 5.0 HIGHER\n#pragma multi_compile_local _ HIGHER', ['HIGHER'], true),
    graphics('GraphicsTargets30Then45', target30 + '\n' + target45),
    graphics('GraphicsTargets45Then30', target45 + '\n' + target30),
    graphics('GraphicsLowBaseOff', lowBase, [], true),
    graphics('GraphicsLowBaseOn', lowBase, ['HIGH'], true),
    graphics('GraphicsHighBaseOff', highBase),
    graphics('GraphicsHighBaseOn', highBase, ['LOW']),
    graphics('GraphicsOrOff', orKeywords),
    graphics('GraphicsOrOne', orKeywords, ['ONE']),
    graphics('GraphicsOrTwo', orKeywords, ['TWO']),
    graphics('GraphicsOrBoth', orKeywords, ['ONE', 'TWO']),
    graphics('GraphicsRequireIntegers', integers),
    graphics('Graphics30RequireIntegers', target30 + '\n' + integers),
    graphics('GraphicsRequireCompute', computeRequirement),
    graphics('Graphics30RequireCompute', target30 + '\n' + computeRequirement),
    ...['randomwrite', 'msaatex', 'mrt8', 'tessellation', 'geometry'].map(feature =>
        graphics('GraphicsRequire_' + feature, '#pragma require ' + feature)),
    graphics('GraphicsTargetGl41', '#pragma target gl4.1'),
    graphics('GraphicsPragmaInclude', target30 + '\n#include_with_pragmas "TargetHeader.hlsl"'),
    graphics('GraphicsOrdinaryInclude', target30 + '\n#include "TargetHeader.hlsl"'),
    graphics('GraphicsMacroOff', conditionalMacro(0)),
    graphics('GraphicsMacroOn', conditionalMacro(1)),
    compute('ComputePlain'),
    {...compute('ComputeGuarded'), guard: true, required: true},
    compute('ComputeTarget30', target30),
    compute('ComputeRequireIntegers', integers),
    compute('Compute30RequireIntegers', target30 + '\n' + integers),
    compute('ComputeRequireCompute', computeRequirement),
    compute('Compute30RequireCompute', target30 + '\n' + computeRequirement),
    compute('ComputeTargets30Then45', target30 + '\n' + target45),
    compute('ComputeTargets45Then30', target45 + '\n' + target30),
];

function shaderSource(row) {
    return `Shader "Hidden/UnityShaderAda/${row.name}"
{
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass
        {
            Name "ObserveTarget"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Frag
${row.directives}
            #include "UnityCG.cginc"
            float4 Frag(v2f_img input) : SV_Target
            {
                return float4(SHADER_TARGET / 255.0, 1, 0, 1);
            }
            ENDCG
        }
    }
}
`;
}

function computeSource(row) {
    const value = row.guard
        ? '#if defined(SHADER_TARGET)\n    Output[threadID.x] = (uint)SHADER_TARGET;\n#else\n    Output[threadID.x] = 0;\n#endif'
        : '    Output[threadID.x] = (uint)SHADER_TARGET;';
    return `#pragma kernel ReadTarget
${row.directives}
RWStructuredBuffer<uint> Output;
[numthreads(1, 1, 1)]
void ReadTarget(uint3 threadID : SV_DispatchThreadID)
{
${value}
}
`;
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-shader-target-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'TargetCases.json'), JSON.stringify({cases}));
    writeFileSync(join(assets, 'TargetHeader.hlsl'), '#pragma target 4.5\n');
    for (const row of cases) {
        const name = row.name + (row.compute ? '.compute' : '.shader');
        writeFileSync(join(assets, name), row.compute ? computeSource(row) : shaderSource(row));
    }
    copyFileSync(join(__dirname, 'TargetMatrixSmoke.cs'), join(assets, 'Editor', 'TargetMatrixSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'TargetMatrixSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['UNITY_TARGET_MATRIX_DEVICE ' + version + ' Metal', 'UNITY_TARGET_MATRIX_PASS ' + version];
    const supplementalTargets = {
        GraphicsTarget20: 20,
        GraphicsTarget35: 35,
        GraphicsTarget40: 35,
        GraphicsTarget46: 45,
        GraphicsTarget50: 45,
        GraphicsConditional50Off: 45,
        GraphicsConditional50On: 45,
        GraphicsRequire_randomwrite: 25,
        GraphicsRequire_msaatex: 45,
        GraphicsRequire_mrt8: 25,
        GraphicsRequire_tessellation: 25,
        GraphicsRequire_geometry: 25,
        ComputeGuarded: 0,
    };
    for (const [name, value] of Object.entries(supplementalTargets))
        expected.push('UNITY_TARGET_MATRIX_CASE ' + name + ' SHADER_TARGET=' + value);
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    for (const row of cases) {
        const prefix = 'UNITY_TARGET_MATRIX_CASE ' + row.name + ' ';
        if (lines.filter(line => line.startsWith(prefix)).length !== 1)
            throw new Error('Missing or ambiguous target matrix row: ' + row.name);
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_TARGET_MATRIX_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
