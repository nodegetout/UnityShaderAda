const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-variant-diagnostics/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['VariantDiagnostics.shader', 'VariantDiagnostics.compute', 'DiagnosticContext.hlsl'];
const fixtureDirectory = join(__dirname, 'Assets');

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-variant-diagnostics-'));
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
    copyFileSync(join(__dirname, 'VariantDiagnosticsSmoke.cs'), join(assets, 'Editor', 'VariantDiagnosticsSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'VariantDiagnosticsSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_SHADER First DIAG_ALT=0 RGBA=255,0,255,255',
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_SHADER First DIAG_ALT=1 RGBA=255,255,255,255',
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_SHADER Second DIAG_ALT=0 RGBA=0,0,255,255',
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_SHADER Second DIAG_ALT=1 RGBA=0,255,255,255',
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_COMPUTE DefaultKernel value=0.25',
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_COMPUTE AlternateKernel value=0.75',
        'UNITY_HLSL_VARIANT_DIAGNOSTICS_PASS ' + version,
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
