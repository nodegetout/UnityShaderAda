const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {resourceHeader, cases, shaderSource, computeCases, computeSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-resource/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-resource-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'ResourceCases.json'), JSON.stringify({shaderNames: Object.keys(cases), computeNames: Object.keys(computeCases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    writeFileSync(join(assets, 'ResourceTypes.hlsl'), resourceHeader);
    for (const [name, fixture] of Object.entries(computeCases)) {
        writeFileSync(join(assets, name + '.compute'), computeSource(fixture));
    }
    copyFileSync(join(__dirname, 'ResourceSmoke.cs'), join(assets, 'Editor', 'ResourceSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ResourceSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const pass = 'UNITY_RESOURCE_PASS ' + version + ' Metal';
    if (!lines.includes(pass)) throw new Error('Missing expected Unity result: ' + pass);
    const red = {
        SampleExact: 17, SampleVectorTruncation: 17, SampleScalarBroadcast: 17,
        SampleIntegerCoordinates: 17, SampleOffset: 29, SampleOffsetTruncation: 29,
        SampleOffsetBroadcast: 17, SampleClamp: 17, SampleClampVector: 17, SampleStatus: 0,
        LoadExact: 29, LoadOffset: 29, LoadVectorTruncation: 29, LoadScalarBroadcast: 17,
        LoadFloatingCoordinates: 29, LoadReturnAlpha: 255, LoadStatus: 0,
        StructuredField: 31, StructuredFieldSwizzle: 37, StructuredFloatIndex: 31,
    };
    const computeValues = {ComputeLoad: 29, ComputeStructuredField: 37, ComputeRWWriteRead: 47, ComputeRWStructWriteRead: 37};
    const expectedWarnings = new Set(['SampleVectorTruncation', 'SampleOffsetTruncation', 'SampleClampVector', 'LoadVectorTruncation']);
    const expectedErrors = {
        SampleFloat1Coordinates: "'Sample': no matching 2 parameter intrinsic method",
        BadSampleStatusLiteral: 'l-value specifies const object',
        BadSampleArity: "'Sample': no matching 1 parameter intrinsic method",
        BadSampleSampler: "'Sample': no matching 2 parameter intrinsic method",
        BadSampleNumericSampler: "'Sample': no matching 2 parameter intrinsic method",
        BadSampleOffsets: "'Sample': no matching 3 parameter intrinsic method",
        BadSampleSwizzle: "invalid subscript 'q'",
        LoadInt1Coordinates: "'Load': no matching 1 parameter intrinsic method",
        BadLoadStatusLiteral: 'l-value specifies const object',
        BadLoadArity: "'Load': no matching 0 parameter intrinsic method",
        BadLoadCoordinates: "'Load': no matching 1 parameter intrinsic method",
        BadLoadOffsets: "'Load': no matching 2 parameter intrinsic method",
        BadLoadSwizzle: "invalid subscript 'q'",
        StructuredUnknownField: "invalid subscript 'unknownTone'",
        StructuredVectorIndex: 'invalid type for index - index must be a scalar',
        ComputeRWUnknownField: "invalid subscript 'unknownTone' at kernel ObserveResource",
        ComputeRWVectorIndex: 'invalid type for index - index must be a scalar',
    };
    for (const [kind, fixtures, values] of [['Shader', cases, red], ['Compute', computeCases, computeValues]]) {
        for (const [name, fixture] of Object.entries(fixtures)) {
            const isShader = kind === 'Shader';
            const source = isShader ? shaderSource(name, fixture) : computeSource(fixture);
            const probeLine = source.split('\n').findIndex(line => line.endsWith('// PROBE')) + 1;
            const prefix = 'UNITY_RESOURCE_CASE ' + kind + ' ' + name + ' ';
            const results = lines.filter(line => line.startsWith(prefix));
            const positive = Object.hasOwn(values, name);
            const outcome = !positive ? 'error' : isShader ? 'pixel=' + values[name] + ',255,0,255' : 'value=' + values[name];
            if (results.length !== 1 || results[0] !== prefix + outcome)
                throw new Error('Unexpected Unity result for ' + name + ': ' + results.join('; '));
            if (positive && !expectedWarnings.has(name)) continue;
            const severity = positive ? 'Warning' : 'Error';
            const message = positive ? 'implicit truncation of vector type' : expectedErrors[name];
            const extension = isShader ? '.shader' : '.compute';
            const file = name + extension + ':' + probeLine + ' ';
            const diagnostic = 'UNITY_RESOURCE_COMPILER ' + kind + ' ' + name + ' ' + severity + ' Metal ';
            const locations = isShader ? ['Assets/' + file] : ['Assets/' + file, file];
            if (!message || !lines.some(line => locations.some(location => line.startsWith(diagnostic + location)) &&
                line.includes(message)))
                throw new Error('Missing expected Unity compiler ' + severity.toLowerCase() + ' for ' + name);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_RESOURCE_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
