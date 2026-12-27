const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {dirname, join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

function write(root, file, source) {
    const path = join(root, file);
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, source);
}

function shader(passes, includeHeader) {
    return [
        '// 🎨 symbol fixture',
        'Shader "Hidden/UnityShaderAda/IndexedSymbols" {',
        '    Properties {',
        '        _IndexedTint ("Tint", Color) = (1, 1, 1, 1)',
        '    }',
        '    HLSLINCLUDE',
        ...(includeHeader ? ['    #include "Types.hlsl"'] : []),
        '    float SharedCurve(float value) { return value; }',
        '    ENDHLSL',
        '    SubShader {',
        ...passes.flatMap(name => [
            '        Pass {',
            '            Name "' + name + '"',
            '            HLSLPROGRAM',
            '            #pragma vertex Vert',
            '            #pragma fragment Frag',
            '            float DuplicateStage(float value) { return SharedCurve(value); } // ' + name.toUpperCase(),
            '            float4 Vert(float4 position : POSITION) : SV_Position { return position; }',
            '            float4 Frag() : SV_Target { return float4(DuplicateStage(0.5), 0, 0, 1); }',
            '            ENDHLSL',
            '        }',
        ]),
        '    }',
        '}',
        '',
    ].join('\n');
}

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-shader-symbol-navigation-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        for (const name of ['ProjectA', 'ProjectB']) {
            const project = join(workspace, name);
            write(project, 'ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 6000.7.1f1\n');
            write(project, 'Packages/manifest.json', '{"dependencies":{}}\n');
        }
        const a = join(workspace, 'ProjectA');
        write(a, 'Assets/Symbols.shader', shader(['North', 'South'], true));
        write(join(workspace, 'ProjectB'), 'Assets/Symbols.shader', shader(['North'], false));
        write(a, 'Assets/Types.hlsl', [
            'struct IndexedPayload',
            '{',
            '    float payloadValue;',
            '    float EvaluatePayload(float gain) { return payloadValue * gain; }',
            '};',
            '',
        ].join('\n'));
        write(a, 'Assets/Work.compute', [
            '#pragma kernel IndexedKernel',
            'RWStructuredBuffer<float> Output;',
            'float ComputeHelper(float value) { return value + 1; }',
            '[numthreads(1, 1, 1)]',
            'void IndexedKernel(uint3 thread : SV_DispatchThreadID) {',
            '    Output[thread.x] = ComputeHelper(thread.x);',
            '}',
            '',
        ].join('\n'));
        write(a, 'Library/History.hlsl', 'float LibrarySymbolLeak(float value) { return value; }\n');
        write(workspace, 'Loose/Assets/Loose.shader', 'Shader "Hidden/UnityShaderAda/NonProjectSymbolLeak" { SubShader { Pass {} } }\n');
        await runLiveHost(workspace, 'shader-symbol-navigation.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
