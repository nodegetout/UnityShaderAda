const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-qualified-overloads/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const hostExport = process.env.ADA_HLSL_QUALIFIED_OVERLOAD_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const sharedAssets = ['QualifiedOverloads.shader', 'QualifiedOverloads.compute', 'QualifiedOverloads.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const source = baseline.toString('utf8');
    const expected = file.endsWith('.hlsl')
        ? source.replace('float Shade(float scalarTone) { return 28.0f', 'float RenamedShade(float scalarTone) { return 28.0f')
            .replace('return Shade(value);', 'return RenamedShade(value);')
        : source.replace('First::Shade(1.0f)', 'First::RenamedShade(1.0f)');
    const actual = readFileSync(join(selected, file));
    if (!actual.equals(Buffer.from(expected)))
        throw new Error('Unexpected VS Code rename bytes in ' + file);
    return [file, actual];
});
if (selected) console.log('VS Code qualified overload rename: ' + selected);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-qualified-overloads-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'QualifiedOverloadCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    for (const [name, bytes] of sharedAssets) writeFileSync(join(assets, name), bytes);
    for (const file of ['QualifiedOverloadsSmoke.cs', 'SharedQualifiedOverloadsSmoke.cs'])
        copyFileSync(join(__dirname, file), join(assets, 'Editor', file));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'QualifiedOverloadsSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_QUALIFIED_OVERLOADS_DEVICE ' + version + ' Metal',
        'UNITY_QUALIFIED_OVERLOADS_SHADER TypeSelection RGBA=17,29,43,53',
        'UNITY_QUALIFIED_OVERLOADS_SHADER ScopeSelection RGBA=71,61,125,29',
        'UNITY_QUALIFIED_OVERLOADS_COMPUTE ObserveOverload values=17,29,43,53,71,61,125,29',
        'UNITY_QUALIFIED_OVERLOADS_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedRed = {
        Control: 11, ExactFloat: 17, ExactUint: 29, ExactFloat2: 41,
        SingleNumeric: 17, SingleBroadcast: 29, NumericVsBroadcast: 29,
        NumericVsBroadcastReordered: 29, FloatNumericVsBroadcast: 29,
        SignedScalarConversions: 29, SingleTruncate: 29, TruncateVsNumeric: 29,
        DefaultTail: 125, OutputAndInout: 15,
    };
    const expectedErrors = {
        SingleWiden: "cannot implicitly convert from 'const float2' to 'float4'",
        CrossedPreference: 'ambiguous function call',
        CrossedPreferenceReordered: 'ambiguous function call',
    };
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_QUALIFIED_OVERLOADS_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (Object.hasOwn(expectedRed, name)) {
            if (!results[0].endsWith(' error=False pixel=' + expectedRed[name] + ',255,0,255'))
                throw new Error('Unexpected qualified overload pixel: ' + results[0]);
        } else {
            const diagnostic = 'UNITY_QUALIFIED_OVERLOADS_COMPILER ' + name + ' Error Metal ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.endsWith("'Scope::Choose': " + expectedErrors[name])))
                throw new Error('Expected Metal compiler error for ' + name + ': ' + expectedErrors[name]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_QUALIFIED_OVERLOADS_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
