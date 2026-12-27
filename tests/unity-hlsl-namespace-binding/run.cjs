const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-namespace-binding/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['NamespaceBinding.shader', 'NamespaceBinding.compute', 'NamespaceBindings.hlsl',
    'Editor/HlslNamespaceBindingSmoke.cs'].map(file =>
    [file, readFileSync(join(__dirname, 'Assets', file))]);

const hostExport = process.env.ADA_HLSL_NAMESPACE_FIXTURE;
if (hostExport) {
    const selected = resolve(hostExport);
    const expectedEdits = {
        'NamespaceBindings.hlsl': [
            ['float Shade = 7;', 'float RenamedShade = 7;'],
            ['struct Payload { float firstValue;', 'struct RenamedPayload { float firstValue;'],
            ['float NamespaceShade() { return Shade;', 'float NamespaceShade() { return RenamedShade;'],
        ],
        'NamespaceBinding.shader': [
            ['First::Payload first;', 'First::RenamedPayload first;'],
            ['First::Shade + first.firstValue', 'First::RenamedShade + first.firstValue'],
        ],
        'NamespaceBinding.compute': [
            ['First::Payload first;', 'First::RenamedPayload first;'],
            ['First::Shade + first.firstValue', 'First::RenamedShade + first.firstValue'],
        ],
    };
    for (const asset of fixtures) {
        const [file, original] = asset;
        if (!Object.hasOwn(expectedEdits, file)) continue;
        let expected = original.toString('utf8');
        for (const [from, to] of expectedEdits[file]) {
            if (!expected.includes(from)) throw new Error('Missing baseline fixture anchor in ' + file + ': ' + from);
            expected = expected.replace(from, to);
        }
        const actual = readFileSync(join(selected, file));
        if (!actual.equals(Buffer.from(expected)))
            throw new Error('Unexpected VS Code rename changes in ' + file);
        asset[1] = actual;
    }
    console.log('VS Code rename fixture: ' + selected);
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-namespace-binding-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, bytes] of fixtures) writeFileSync(join(assets, file), bytes);

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'HlslNamespaceBindingSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_NAMESPACE_BINDING_DEVICE ' + version + ' Metal',
        'UNITY_HLSL_NAMESPACE_BINDING_SHADER NamespaceBinding RGBA=56,255,0,255',
        'UNITY_HLSL_NAMESPACE_BINDING_COMPUTE ObserveNamespace value=59',
        'UNITY_HLSL_NAMESPACE_BINDING_PASS ' + version,
    ];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
