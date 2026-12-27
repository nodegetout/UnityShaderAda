const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

const good = 'float4 Evaluate() { return float4(1, 0, 0, 1); }';
const bad = 'float4 Evaluate() { return float4(float2(1.0, 2.0]), 0, 1); }';
const delim = macro => ['#if defined(' + macro + ')', bad, '#else', good, '#endif'];
const missing = (macro, path) => ['#if defined(' + macro + ')', '#include "' + path + '"', '#endif', good];
const feature = '#pragma multi_compile_local _ BAD_BRANCH';

function shader(name, passes, shared = []) {
    return [
        'Shader "Hidden/UnityShaderAda/' + name + '" {',
        ...(shared.length ? ['HLSLINCLUDE', ...shared, 'ENDHLSL'] : []),
        'SubShader {',
        ...passes.flatMap(([pass, source]) => [
            'Pass {',
            'Name "' + pass + '"',
            'HLSLPROGRAM',
            '#pragma vertex Vert',
            '#pragma fragment Frag',
            'float4 Vert(float4 position : POSITION) : SV_Position { return position; } // ' + pass + '_CURSOR',
            ...source,
            'float4 Frag() : SV_Target { return Evaluate(); }',
            'ENDHLSL',
            '}',
        ]),
        '}',
        '}',
        '',
    ];
}

function compute(body) {
    return [
        '#pragma kernel CleanKernel',
        '#pragma kernel BrokenKernel BAD_BRANCH=1',
        'RWStructuredBuffer<float4> Output;',
        ...body,
        '[numthreads(1, 1, 1)]',
        'void CleanKernel(uint3 id : SV_DispatchThreadID) { Output[id.x] = Evaluate(); }',
        '[numthreads(1, 1, 1)]',
        'void BrokenKernel(uint3 id : SV_DispatchThreadID) { Output[id.x] = Evaluate(); }',
        '',
    ];
}

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-variant-syntax-diagnostics-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const assets = join(workspace, 'Assets');
        mkdirSync(assets);
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        const write = (name, lines) => writeFileSync(join(assets, name), lines.join('\n'));
        write('EmbeddedDelimiter.shader', shader('EmbeddedDelimiter', [['Probe', [feature, ...delim('BAD_BRANCH')]]]));
        write('EmbeddedMissing.shader', shader('EmbeddedMissing',
            [['Probe', [feature, ...missing('BAD_BRANCH', 'MissingEmbedded.hlsl')]]]));
        write('ExternalDelimiter.hlsl', [...delim('BAD_BRANCH'), '']);
        write('ExternalMissing.hlsl', [...missing('BAD_BRANCH', 'MissingExternal.hlsl'), '']);
        write('ExternalVariants.shader', shader('ExternalVariants', [
            ['DelimiterClean', ['#include "ExternalDelimiter.hlsl"']],
            ['DelimiterBroken', ['#define BAD_BRANCH 1', '#include "ExternalDelimiter.hlsl"']],
            ['MissingClean', ['#include "ExternalMissing.hlsl"']],
            ['MissingBroken', ['#define BAD_BRANCH 1', '#include "ExternalMissing.hlsl"']],
        ]));
        write('KernelDelimiter.compute', compute(delim('BAD_BRANCH')));
        write('KernelMissing.compute', compute(missing('BAD_BRANCH', 'MissingKernel.hlsl')));
        write('SharedDelimiter.shader', shader('SharedDelimiter', [
            ['SharedA', [feature]], ['SharedB', [feature]],
        ], delim('BAD_BRANCH')));
        write('UnknownDelimiter.shader', shader('UnknownDelimiter', [['Probe', delim('SHADER_API_METAL')]]));
        await runLiveHost(workspace, 'variant-syntax-diagnostics.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
