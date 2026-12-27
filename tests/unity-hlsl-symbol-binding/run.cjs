const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-symbol-binding/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['SymbolBinding.shader', 'SymbolBinding.compute', 'SymbolBindings.hlsl',
    'MissingSymbolBinding.compute', 'Editor/HlslSymbolBindingSmoke.cs'].map(file =>
    [file, readFileSync(join(__dirname, 'Assets', file))]);

const hostExport = process.env.ADA_HLSL_SYMBOL_BINDING_FIXTURE;
if (hostExport) {
    const selected = resolve(hostExport);
    const expectedEdits = {
        'SymbolBindings.hlsl': [
            ['float BindingValue = 7;', 'float RenamedBindingValue = 7;'],
            ['struct BindingPayload', 'struct RenamedBindingPayload'],
            ['typedef BindingPayload', 'typedef RenamedBindingPayload'],
            ['#define BINDING_SCALE(', '#define RENAMED_BINDING_SCALE('],
            ['payload.value = BINDING_SCALE(', 'payload.value = RENAMED_BINDING_SCALE('],
            ['return BindingValue + BINDING_OFFSET', 'return RenamedBindingValue + BINDING_OFFSET'],
        ],
        'SymbolBinding.shader': [
            ['BindingPayload payload;', 'RenamedBindingPayload payload;'],
            ['BINDING_SCALE(1)', 'RENAMED_BINDING_SCALE(1)'],
            ['+ BindingValue - 7', '+ RenamedBindingValue - 7'],
        ],
        'SymbolBinding.compute': [
            ['BindingPayload payload;', 'RenamedBindingPayload payload;'],
            ['BINDING_SCALE(1)', 'RENAMED_BINDING_SCALE(1)'],
            ['+ BindingValue - 7', '+ RenamedBindingValue - 7'],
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

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-symbol-binding-'));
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
        '-executeMethod', 'HlslSymbolBindingSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_SYMBOL_BINDING_DEVICE ' + version + ' Metal',
        'UNITY_HLSL_SYMBOL_BINDING_SHADER SharedBinding RGBA=17,255,0,255',
        'UNITY_HLSL_SYMBOL_BINDING_SHADER IndependentBinding RGBA=5,255,0,255',
        'UNITY_HLSL_SYMBOL_BINDING_COMPUTE ObserveBinding value=29',
        'UNITY_HLSL_SYMBOL_BINDING_MISSING Error MissingBinding',
        'UNITY_HLSL_SYMBOL_BINDING_PASS ' + version,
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
