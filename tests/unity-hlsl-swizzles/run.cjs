const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-swizzles/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const rejectedFixtures = [
    'BadVectorBounds', 'BadVectorMixed', 'BadVectorLong', 'BadMatrixBounds', 'BadMatrixMixed', 'BadRepeatedWrite',
    'BadMatrixRepeatedWrite',
];
const probeExpectations = {
    ProbeScalarReplicate: 'ACCEPT',
    ProbeScalarY: 'REJECT',
    ProbeMatrixSingleRow: 'ACCEPT',
    ProbeMatrixSingleRowBounds: 'REJECT',
};
const probes = [...Object.keys(probeExpectations), 'ProbeChainWriteRepeated', 'ProbeChainWriteSingle',
    'ProbeParenthesizedWriteRepeated'];
const fixtures = ['SwizzleSmoke.shader', 'SwizzleSmoke.compute', 'SwizzleSmoke.hlsl',
    ...[...rejectedFixtures, ...probes].map(name => name + '.shader')];
const fixtureDirectory = join(__dirname, 'Assets');

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-swizzles-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const file of fixtures) copyFileSync(join(fixtureDirectory, file), join(assets, file));
    copyFileSync(join(__dirname, 'SwizzleSmoke.cs'), join(assets, 'Editor', 'SwizzleSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'SwizzleSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_SWIZZLES_SHADER SwizzleA RGBA=0,255,0,255',
        'UNITY_HLSL_SWIZZLES_COMPUTE CSMain value=1',
        ...rejectedFixtures.map(name => 'UNITY_HLSL_SWIZZLES_REJECTED ' + name),
        'UNITY_HLSL_SWIZZLES_PASS ' + version,
    ];
    for (const probe of probes) {
        const prefix = 'UNITY_HLSL_SWIZZLES_PROBE ' + probe + ' ';
        const result = lines.filter(line => line === prefix + 'ACCEPT' || line === prefix + 'REJECT');
        if (result.length !== 1) throw new Error('Missing or ambiguous Unity result: ' + probe);
        const expectation = probeExpectations[probe];
        if (expectation && result[0] !== prefix + expectation)
            throw new Error('Unexpected Unity result: ' + result[0] + ' (expected ' + expectation + ')');
        console.log(result[0]);
    }
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
