const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {cases, shaderSource} = require('./fixtures.cjs');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-namespace-fallback/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const hostExport = process.env.ADA_HLSL_NAMESPACE_FALLBACK_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const sharedAssets = ['NamespaceFallback.shader', 'NamespaceFallback.compute', 'NamespaceFallback.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const actual = readFileSync(join(selected, file));
    const source = baseline.toString('utf8');
    const expected = file.endsWith('.hlsl')
        ? source.replace('float Shade(float rootValue)', 'float RootShade(float rootValue)')
            .replace('float Shade(float localValue)', 'float LocalShade(float localValue)')
            .replace(/A::B::Shade(?=\(1\.0f\); \/\/ (?:MISSING_NESTED|MISSING_MEMBER|ROOT_CALL))/g, 'A::B::RootShade')
            .replace('A::B::Shade(1.0f); // LOCAL_CALL', 'A::B::LocalShade(1.0f); // LOCAL_CALL')
        : source.replace('::A::B::Shade(1.0f)', '::A::B::RootShade(1.0f)');
    if (!actual.equals(Buffer.from(expected)))
        throw new Error('Unexpected VS Code rename bytes in ' + file);
    return [file, actual];
});
if (selected) console.log('Verified VS Code namespace fallback renames: ' + selected);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-namespace-fallback-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'NamespaceFallbackCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    for (const [name, bytes] of sharedAssets) writeFileSync(join(assets, name), bytes);
    for (const file of ['NamespaceFallbackSmoke.cs', 'SharedNamespaceFallbackSmoke.cs'])
        copyFileSync(join(__dirname, file), join(assets, 'Editor', file));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'NamespaceFallbackSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_NAMESPACE_FALLBACK_DEVICE ' + version + ' Metal',
        'UNITY_NAMESPACE_FALLBACK_SHADER FallbackSelection RGBA=17,17,29,17',
        'UNITY_NAMESPACE_FALLBACK_COMPUTE ObserveFallback values=17,17,29,17,17',
        'UNITY_NAMESPACE_FALLBACK_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_NAMESPACE_FALLBACK_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name);
        if (name === 'WrongArity') {
            const diagnostic = 'UNITY_NAMESPACE_FALLBACK_COMPILER WrongArity Error Metal ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) &&
                    line.endsWith("'Outer::A::B::Shade': no matching 1 parameter function")))
                throw new Error('Expected the nearest function group to report a wrong-arity error.');
        } else {
            const red = name === 'LocalConversionAgainstRootExact' ? 41 : name === 'LocalControl' ? 29 : 17;
            if (!results[0].endsWith(' error=False pixel=' + red + ',255,0,255'))
                throw new Error('Unexpected namespace lookup pixel: ' + results[0]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_NAMESPACE_FALLBACK_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
