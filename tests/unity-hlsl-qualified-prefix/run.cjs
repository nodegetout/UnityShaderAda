const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-qualified-prefix/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const hostExport = process.env.ADA_HLSL_QUALIFIED_PREFIX_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const sharedAssets = ['QualifiedPrefix.shader', 'QualifiedPrefix.compute', 'QualifiedPrefix.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const actual = readFileSync(join(selected, file));
    if (!actual.equals(baseline))
        throw new Error('Unexpected VS Code source changes in ' + file);
    return [file, actual];
});
if (selected) console.log('Verified byte-identical VS Code qualified prefix fixture: ' + selected);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-qualified-prefix-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'QualifiedPrefixCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    for (const [name, bytes] of sharedAssets) writeFileSync(join(assets, name), bytes);
    for (const file of ['QualifiedPrefixSmoke.cs', 'SharedQualifiedPrefixSmoke.cs'])
        copyFileSync(join(__dirname, file), join(assets, 'Editor', file));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'QualifiedPrefixSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_QUALIFIED_PREFIX_DEVICE ' + version + ' Metal',
        'UNITY_QUALIFIED_PREFIX_SHADER PrefixSelection RGBA=17,29,43,255',
        'UNITY_QUALIFIED_PREFIX_COMPUTE ObservePrefix values=17,29,43',
        'UNITY_QUALIFIED_PREFIX_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const expectedRed = {
        ExactInput: 11, ExactOutput: 29, ExactInout: 43, LiteralInput: 11,
        LiteralOutputCandidate: 11, WritableSwizzle: 29, RepeatedSwizzle: 10,
    };
    const expectedErrors = {
        LiteralInoutCandidate: 'l-value specifies const object',
        LiteralOnlyOutput: 'out parameters require l-value arguments',
        OutOnlyRepeatedSwizzle: 'out parameters require l-value arguments',
        OutScalarCopyBack: "cannot convert output parameter from 'float' to 'float2'",
        InoutScalarCopyBack: "cannot convert output parameter from 'float' to 'float2'",
        OutTruncate: "cannot implicitly convert output parameter from 'float2' to 'float4'",
        OutWiden: "cannot convert output parameter from 'float2' to 'float'",
        InoutTruncate: "cannot implicitly convert output parameter from 'float2' to 'float4'",
        InoutBroadcast: "cannot convert output parameter from 'float2' to 'float'",
        SameTypeInOut: 'ambiguous function call',
        SameTypeInoutOut: 'ambiguous function call',
    };
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_QUALIFIED_PREFIX_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (Object.hasOwn(expectedRed, name)) {
            if (!results[0].endsWith(' error=False pixel=' + expectedRed[name] + ',255,0,255'))
                throw new Error('Unexpected qualifier pixel: ' + results[0]);
        } else {
            const diagnostic = 'UNITY_QUALIFIED_PREFIX_COMPILER ' + name + ' Error Metal ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.endsWith(expectedErrors[name])))
                throw new Error('Expected Metal compiler error for ' + name + ': ' + expectedErrors[name]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_QUALIFIED_PREFIX_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
