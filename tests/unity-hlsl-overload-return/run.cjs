const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {returnHeader, cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-overload-return/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-overload-return-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'OverloadReturnCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    writeFileSync(join(assets, 'ReturnTypes.hlsl'), returnHeader);
    copyFileSync(join(__dirname, 'OverloadReturnSmoke.cs'), join(assets, 'Editor', 'OverloadReturnSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'OverloadReturnSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_OVERLOAD_RETURN_DEVICE ' + version + ' Metal',
        'UNITY_OVERLOAD_RETURN_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedRed = {
        ExactScalarMember: 11, ExactVectorMember: 22, QualifiedSiblingMember: 42, ConvertedUniqueMember: 22,
        ExactVectorWideSwizzle: 27, ExactVectorNarrowSwizzle: 13, OutputWritableMember: 60,
        OutputWritableSwizzleMember: 60, OutputLiteralFallsBack: 11,
    };
    const expectedErrors = {
        WrongFieldAfterExactCall: "invalid subscript 'vectorTone'",
        OutOfRangeAfterExactCall: "invalid subscript 'z'",
        CrossedAmbiguity: "'Pair': ambiguous function call",
        AliasAmbiguity: "'AliasCase': ambiguous function call",
        WrongArity: "'Scope::Build': no matching 0 parameter function",
        WidenVectorNoMatch: "'Widen': cannot implicitly convert from 'const float2' to 'float4'",
        WidenMatrixNoMatch: "'WidenMatrix': cannot implicitly convert from 'const float2x2' to 'float3x3'",
    };
    for (const [name, fixture] of Object.entries(cases)) {
        const prefix = 'UNITY_OVERLOAD_RETURN_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (Object.hasOwn(expectedRed, name)) {
            if (!results[0].endsWith(' error=False pixel=' + expectedRed[name] + ',255,0,255'))
                throw new Error('Unexpected overload return pixel: ' + results[0]);
        } else {
            const probeLine = shaderSource(name, fixture).split('\n').findIndex(line => line.endsWith('// PROBE')) + 1;
            const diagnostic = 'UNITY_OVERLOAD_RETURN_COMPILER ' + name + ' Error Metal Assets/' + name + '.shader:' + probeLine + ' ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.endsWith(expectedErrors[name])))
                throw new Error('Unexpected overload return diagnostic: ' + results[0]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_OVERLOAD_RETURN_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
