const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {textureHeader, cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-texture-sampling/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-texture-sampling-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'TextureSamplingCases.json'), JSON.stringify({shaderNames: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    writeFileSync(join(assets, 'TextureSamplingTypes.hlsl'), textureHeader);
    copyFileSync(join(__dirname, 'TextureSamplingSmoke.cs'), join(assets, 'Editor', 'TextureSamplingSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'TextureSamplingSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const pass = 'UNITY_TEXTURE_SAMPLING_PASS ' + version + ' Metal';
    if (!lines.includes(pass)) throw new Error('Missing expected Unity result: ' + pass);
    const red = {
        LevelExact: 43, LevelOffset: 23, LevelBroadcastCoordinates: 43, LevelTruncatedCoordinates: 43,
        LevelTruncatedLod: 43, LevelStatus: 0, GradExact: 43, GradOffset: 23, GradScalarBroadcast: 43,
        GradTruncatedWidth: 43, GradClamp: 43, GradStatus: 0,
        ArraySampleExact: 29, ArraySampleSliceZero: 23, ArraySampleOffset: 35, ArraySampleBroadcast: 23,
        ArraySampleTruncation: 29, ArraySampleClamp: 29, ArraySampleStatus: 0,
        ArrayLevelExact: 79, ArrayLevelOffset: 35, ArrayLevelStatus: 0,
        ArrayGradExact: 79, ArrayGradOffset: 35, ArrayGradTruncation: 79, ArrayGradBroadcast: 79,
        ArrayGradClamp: 79, ArrayGradStatus: 0, ArrayLoadExact: 79, ArrayLoadSliceZero: 61,
        ArrayLoadOffset: 35, ArrayLoadStatus: 0, ArrayTypedPair: 80, ArrayBareFloat4: 255,
    };
    const expectedWarnings = new Set([
        'LevelTruncatedCoordinates', 'LevelTruncatedLod', 'GradTruncatedWidth', 'ArraySampleTruncation', 'ArrayGradTruncation',
    ]);
    const expectedErrors = {
        BadLevelArity: "'SampleLevel': no matching 2 parameter intrinsic method",
        BadLevelStatusLiteral: 'l-value specifies const object',
        BadGradArity: "'SampleGrad': no matching 3 parameter intrinsic method",
        BadGradWidth: "'SampleGrad': no matching 4 parameter intrinsic method",
        BadArraySampleUVWidth: "'Sample': no matching 2 parameter intrinsic method",
        BadArrayLevelUVWidth: "'SampleLevel': no matching 3 parameter intrinsic method",
        BadArrayGradWidth: "'SampleGrad': no matching 4 parameter intrinsic method",
        BadArrayGradUVWidth: "'SampleGrad': no matching 4 parameter intrinsic method",
        BadArrayLoadWidth: "'Load': no matching 1 parameter intrinsic method",
        BadArrayTypedPairSwizzle: "invalid subscript 'z'",
    };
    for (const [name, fixture] of Object.entries(cases)) {
        const prefix = 'UNITY_TEXTURE_SAMPLING_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        const positive = Object.hasOwn(red, name);
        const outcome = positive ? 'pixel=' + red[name] + ',255,0,255' : 'error';
        if (results.length !== 1 || results[0] !== prefix + outcome)
            throw new Error('Unexpected Unity result for ' + name + ': ' + results.join('; '));
        if (positive && !expectedWarnings.has(name)) continue;
        const probeLine = shaderSource(name, fixture).split('\n').findIndex(line => line.endsWith('// PROBE')) + 1;
        const severity = positive ? 'Warning' : 'Error';
        const message = positive ? 'implicit truncation of vector type' : expectedErrors[name];
        const diagnostic = 'UNITY_TEXTURE_SAMPLING_COMPILER ' + name + ' ' + severity +
            ' Metal Assets/' + name + '.shader:' + probeLine + ' ';
        if (!message || !lines.some(line => line.startsWith(diagnostic) && line.includes(message)))
            throw new Error('Missing Unity compiler ' + severity.toLowerCase() + ' for ' + name);
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_TEXTURE_SAMPLING_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
