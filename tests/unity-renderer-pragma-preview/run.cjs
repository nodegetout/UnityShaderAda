const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-renderer-pragma-preview/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const only = renderers => '#pragma only_renderers ' + renderers;
const exclude = renderers => '#pragma exclude_renderers ' + renderers;
const conditional = enabled => [
    '#define RENDERER_LIMIT ' + enabled,
    '#if RENDERER_LIMIT',
    only('vulkan'),
    '#endif',
].join('\n');
const cases = {
    Control: '',
    OnlyMetal: only('metal'),
    OnlyVulkan: only('vulkan'),
    OnlyMetalVulkan: only('metal vulkan'),
    ExcludeMetal: exclude('metal'),
    ExcludeGles3: exclude('gles3'),
    OnlyThenExcludeMetal: only('metal vulkan') + '\n' + exclude('metal'),
    ExcludeThenOnlyMetal: exclude('metal') + '\n' + only('metal vulkan'),
    OnlyMetalThenVulkan: only('metal') + '\n' + only('vulkan'),
    OnlyVulkanThenMetal: only('vulkan') + '\n' + only('metal'),
    ExcludeMetalThenGles3: exclude('metal') + '\n' + exclude('gles3'),
    ExcludeGles3ThenMetal: exclude('gles3') + '\n' + exclude('metal'),
    ConditionalOff: conditional(0),
    ConditionalOn: conditional(1),
    AwareInclude: '#include_with_pragmas "RendererHeader.hlsl"',
    OrdinaryInclude: '#include "RendererHeader.hlsl"',
};

function shaderSource(name, directives) {
    return `Shader "Hidden/UnityShaderAda/RendererMatrix/${name}" {
    SubShader {
        Pass {
            Name "ObserveRenderer"
            ZTest Always ZWrite Off Cull Off
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            ${directives}
            #include "UnityCG.cginc"
            fixed4 frag(v2f_img input) : SV_Target { return fixed4(0, 1, 0, 1); }
            ENDCG
        }
    }
    Fallback Off
}
`;
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-renderer-pragma-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'RendererCases.json'), JSON.stringify({names: Object.keys(cases)}));
    writeFileSync(join(assets, 'RendererHeader.hlsl'), '#pragma only_renderers vulkan\n');
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    copyFileSync(join(__dirname, 'RendererMatrixSmoke.cs'), join(assets, 'Editor', 'RendererMatrixSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'RendererMatrixSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['UNITY_RENDERER_MATRIX_DEVICE ' + version + ' Metal', 'UNITY_RENDERER_MATRIX_PASS ' + version];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const availableCases = new Set([
        'Control', 'OnlyMetal', 'OnlyMetalVulkan', 'ExcludeGles3',
        'ExcludeThenOnlyMetal', 'OnlyVulkanThenMetal', 'ConditionalOff',
    ]);
    if (!version.startsWith('2022.3.')) availableCases.add('OrdinaryInclude');
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_RENDERER_MATRIX_CASE ' + name + ' ';
        const expectedStatus = availableCases.has(name)
            ? 'supported=True pass=0 compiled=True error=False pixel=0,255,0,255'
            : 'supported=False pass=-1 compiled=False error=False';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1 || results[0] !== prefix + expectedStatus)
            throw new Error('Unexpected renderer result for ' + name + ': ' + results.join('; '));
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_RENDERER_MATRIX_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
