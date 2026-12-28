const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-macro-operators/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const pasteMacros = `#define RAW_CAT(left, right) left ## right
#define CAT(left, right) RAW_CAT(left, right)
#define BASE expanded
#define BASE_flag 11
#define expanded_flag 22`;
const pasteCases = {
    Control: '#define RESULT 1',
    PasteRawLiteral: pasteMacros + '\n#if RAW_CAT(BASE, _flag) == 11\n#define RESULT 1\n#endif',
    PasteRawExpanded: pasteMacros + '\n#if RAW_CAT(BASE, _flag) == 22\n#define RESULT 1\n#endif',
    PasteExpanded: pasteMacros + '\n#if CAT(BASE, _flag) == 22\n#define RESULT 1\n#endif',
    PasteRawRightOperand: pasteMacros + '\n#define SUFFIX _flag\n#if RAW_CAT(expanded, SUFFIX) == 22\n#define RESULT 1\n#endif',
    PasteFunctionCall: pasteMacros + '\n#define FEATURE_TEST(value) ((value) >= 3)\n#if RAW_CAT(FEATURE, _TEST)(3) && !RAW_CAT(FEATURE, _TEST)(2)\n#define RESULT 1\n#endif',
    PasteMultipleTokens: pasteMacros + '\n#if RAW_CAT(1 + 2, 0 * 2) == 41\n#define RESULT 1\n#endif',
    PasteEmptyLeft: pasteMacros + '\n#if CAT(, expanded_flag) == 22\n#define RESULT 1\n#endif',
    PasteEmptyRight: pasteMacros + '\n#if CAT(expanded_flag, ) == 22\n#define RESULT 1\n#endif',
};
const includeCases = {
    QuotedInclude: '#include "Relative.hlsl"',
    MacroInclude: '#define FILE "Relative.hlsl"\n#include FILE',
    StringifiedInclude: '#define STRINGIFY(value) #value\n#include STRINGIFY(Relative.hlsl)',
    RawStringifiedAlias: '#define AliasSource Other\n#define STRINGIFY(value) #value\n#include STRINGIFY(AliasSource.hlsl)',
    QuotedSpaceInclude: '#include "Preview Folder/Spaced Header.hlsl"',
    StringifiedSpaceInclude: '#define STRINGIFY(value) #value\n#include STRINGIFY(Preview Folder/Spaced Header.hlsl)',
    WrappedStringifiedAlias: '#define AliasSource Other\n#define STRINGIFY(value) #value\n#define WRAP(value) STRINGIFY(value)\n#include WRAP(AliasSource.hlsl)',
};

const group = process.env.ADA_MACRO_OPERATORS_GROUP;
if (group && !['paste', 'include', 'variadic', 'precision'].includes(group))
    throw new Error('ADA_MACRO_OPERATORS_GROUP must be paste, include, variadic, or precision.');
const variadic = group === 'variadic' ? require('./variadic.cjs') : undefined;
const precision = group === 'precision' ? require('./precision.cjs') : undefined;
const precisionModel = precision ? process.env.ADA_SHADER_PRECISION_MODEL : '';
if (precision && !['PlatformDefault', 'Unified'].includes(precisionModel))
    throw new Error('ADA_SHADER_PRECISION_MODEL must be PlatformDefault or Unified.');
const cases = variadic ? variadic.cases : precision ? precision.cases : {
    ...(group === 'include' ? {} : pasteCases),
    ...(group === 'paste' ? {} : includeCases),
};

function shaderSource(name, directives) {
    const plain = name.startsWith('Plain');
    const hlsl = plain || name.startsWith('HlslProgram');
    return `Shader "Hidden/UnityShaderAda/MacroOperators/${name}" {
    SubShader {
        Pass {
            Name "ObserveOperator"
            ZTest Always ZWrite Off Cull Off
            ${hlsl ? 'HLSLPROGRAM' : 'CGPROGRAM'}
            ${plain ? '#pragma target 4.5' : ''}
            #pragma vertex ${plain ? 'vert' : 'vert_img'}
            #pragma fragment frag
            ${directives}
            ${plain ? 'float4 vert(uint id : SV_VertexID) : SV_POSITION { return float4(float2(id & 1, (id >> 1) & 1) * 4.0 - 1.0, 0.0, 1.0); }' : '#include "UnityCG.cginc"'}
            float4 frag(${plain ? '' : 'v2f_img input'}) : SV_Target {
            #if defined(ADA_PRECISION_PROBE)
                return float4(VALUE / 255.0, 1, 0, 1);
            #elif defined(ADA_EXPRESSION_RESULT)
                return ADA_EXPRESSION_RESULT == 1.5 ? fixed4(0, 1, 0, 1) : fixed4(1, 0, 0, 1);
            #elif RESULT
                return fixed4(0, 1, 0, 1);
            #else
                return fixed4(1, 0, 0, 1);
            #endif
            }
            ${hlsl ? 'ENDHLSL' : 'ENDCG'}
        }
    }
    Fallback Off
}
`;
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-macro-operators-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    const testCompute = group !== 'include' && !variadic && !precision;
    const testComputedIncludes = group !== 'paste' && !variadic && !precision;
    writeFileSync(join(project, 'MacroOperatorCases.json'),
        JSON.stringify({names: Object.keys(cases), testCompute, testComputedIncludes,
            precisionModel, computeDiagnosticNames: variadic ? Object.keys(variadic.computeCases) :
                precision ? precision.computeNames : []}));
    if (testComputedIncludes) {
        copyFileSync(join(__dirname, 'Assets', 'ComputedIncludes.compute'), join(assets, 'ComputedIncludes.compute'));
        writeFileSync(join(assets, 'QuotedKernel.hlsl'), '#define KERNEL_VALUE 17\n');
        writeFileSync(join(assets, 'StringifiedKernel.hlsl'), '#define KERNEL_VALUE 29\n');
        mkdirSync(join(assets, 'Preview Folder'));
        writeFileSync(join(assets, 'Preview Folder', 'Spaced Header.hlsl'), '#define RESULT 1\n');
    }
    if (testCompute) {
        writeFileSync(join(assets, 'PasteOperators.compute'), `#pragma kernel LiteralProfile BASE=literal
#pragma kernel ExpandedProfile BASE=expanded
#define RAW_CAT(left, right) left ## right
#define CAT(left, right) RAW_CAT(left, right)
#define BASE_flag 99
#define literal_flag 11
#define expanded_flag 22
#if RAW_CAT(BASE, _flag) == 11 && CAT(BASE, _flag) == 11
#define RESULT 11
#elif RAW_CAT(BASE, _flag) == 22 && CAT(BASE, _flag) == 22
#define RESULT 22
#else
#define RESULT 0
#endif

RWStructuredBuffer<uint> Output;
[numthreads(1, 1, 1)]
void LiteralProfile(uint3 threadID : SV_DispatchThreadID) { Output[threadID.x] = RESULT; }
[numthreads(1, 1, 1)]
void ExpandedProfile(uint3 threadID : SV_DispatchThreadID) { Output[threadID.x] = RESULT; }
`);
    }
    writeFileSync(join(assets, 'Relative.hlsl'), '#define RESULT 1\n');
    writeFileSync(join(assets, 'AliasSource.hlsl'), '#define RESULT 0\n');
    writeFileSync(join(assets, 'Other.hlsl'), '#define RESULT 1\n');
    if (variadic) {
        writeFileSync(join(assets, 'Variadic,Header.hlsl'), '#define RESULT 1\n');
        for (const [name, definitions] of Object.entries(variadic.computeCases)) {
            writeFileSync(join(assets, name + '.compute'), variadic.computeSource(definitions));
        }
    }
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'),
            shaderSource(name, precision ? '#define ADA_PRECISION_PROBE 1\n' + directives : directives));
        if (precision?.computeNames.includes(name))
            writeFileSync(join(assets, name + '.compute'), precision.computeSource(directives));
    }
    copyFileSync(join(__dirname, 'MacroOperatorSmoke.cs'), join(assets, 'Editor', 'MacroOperatorSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'MacroOperatorSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['UNITY_MACRO_OPERATORS_DEVICE ' + version + ' Metal', 'UNITY_MACRO_OPERATORS_PASS ' + version];
    if (testCompute) expected.push('UNITY_MACRO_OPERATORS_COMPUTE LiteralProfile value=11',
        'UNITY_MACRO_OPERATORS_COMPUTE ExpandedProfile value=22');
    if (testComputedIncludes) expected.push('UNITY_MACRO_OPERATORS_COMPUTE QuotedProfile value=17',
        'UNITY_MACRO_OPERATORS_COMPUTE StringifiedProfile value=29');
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    if (precision) {
        const settings = readFileSync(join(project, 'ProjectSettings', 'ProjectSettings.asset'), 'utf8');
        precision.verify(precisionModel, lines, settings);
        for (const line of lines.filter(line => line.startsWith('UNITY_MACRO_OPERATORS_'))) console.log(line);
        rmSync(temp, {recursive: true, force: true});
        process.exit(0);
    }
    const falseCases = new Set(['PasteRawLiteral', 'RawStringifiedAlias']);
    const controls = new Set(['Control', 'HlslProgramControl', 'FloatTokenPaste']);
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_MACRO_OPERATORS_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous macro operator row: ' + name);
        if (variadic && !controls.has(name)) {
            if (!results[0].endsWith(' error=True'))
                throw new Error('Expected a compiler error: ' + results[0]);
            continue;
        }
        const expected = falseCases.has(name) ? '255,0,0,255' : '0,255,0,255';
        if (!results[0].endsWith(' pixel=' + expected))
            throw new Error('Expected RGBA ' + expected + ': ' + results[0]);
    }
    if (variadic) {
        const rejected = [...Object.keys(cases).filter(name => !controls.has(name)),
            ...Object.keys(variadic.computeCases)];
        for (const name of rejected) {
            const diagnostic = variadic.diagnostics[name] ?? 'Variadic macros are not supported.';
            const prefix = 'UNITY_MACRO_OPERATORS_COMPILER ' + name + ' Error ';
            if (!lines.some(line => line.startsWith(prefix) && line.endsWith(' ' + diagnostic)))
                throw new Error('Missing expected Unity compiler error for ' + name + ' (' + diagnostic + ')');
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_MACRO_OPERATORS_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
