const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-qualified-variant/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const hostExport = process.env.ADA_HLSL_QUALIFIED_VARIANT_FIXTURE;
const selected = hostExport ? resolve(hostExport) : undefined;
const fixtures = ['QualifiedVariant.shader', 'QualifiedVariant.compute', 'VariantPrimary.hlsl', 'VariantSecondary.hlsl'].map(file => {
    const baseline = readFileSync(join(__dirname, 'Assets', file));
    if (!selected) return [file, baseline];
    const actual = readFileSync(join(selected, file));
    if (!actual.equals(baseline)) throw new Error('Unexpected VS Code source changes in ' + file);
    return [file, actual];
});
const editorScript = 'Editor/QualifiedVariantSmoke.cs';
fixtures.push([editorScript, readFileSync(join(__dirname, 'Assets', editorScript))]);
if (selected) console.log('Verified byte-identical VS Code qualified variant fixture: ' + selected);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-qualified-variant-'));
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
    const shader = readFileSync(join(assets, 'QualifiedVariant.shader'), 'utf8');
    const markers = [...shader.matchAll(/^([ \t]*)\/\/! MODE:([12])$/gm)];
    if (markers.length !== 2 || markers[0][2] !== '1' || markers[1][2] !== '2')
        throw new Error('Expected MODE comments in Pass order.');
    const injected = shader.replace(/^([ \t]*)\/\/! MODE:([12])$/gm, '$&\n$1#define MODE $2');
    writeFileSync(join(project, 'Injected.shader'), injected);

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'QualifiedVariantSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_QUALIFIED_VARIANT_SHADER original VariantA RGBA=17,19,0,255',
        'UNITY_QUALIFIED_VARIANT_SHADER original VariantB RGBA=17,19,0,255',
        'UNITY_QUALIFIED_VARIANT_SHADER injected VariantA RGBA=17,19,0,255',
        'UNITY_QUALIFIED_VARIANT_SHADER injected VariantB RGBA=29,31,0,255',
        'UNITY_QUALIFIED_VARIANT_COMPUTE KernelA values=17,19',
        'UNITY_QUALIFIED_VARIANT_COMPUTE KernelB values=29,31',
        'UNITY_QUALIFIED_VARIANT_PASS ' + version + ' Metal',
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
