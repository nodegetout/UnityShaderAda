const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-variant-pragma-entries/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const shader = readFileSync(join(__dirname, 'PragmaEntries.shader'), 'utf8');
const kernel = readFileSync(join(__dirname, 'PragmaKernel.compute'), 'utf8');
const shaderName = 'Hidden/UnityShaderAda/PragmaEntries';
const define = '#define ADA_ENTRY_PROFILE 0';
const kernelPragma = '#pragma kernel MainKernel ADA_KERNEL_VALUE=17';
if (!shader.includes(shaderName) || !shader.includes(define) || !kernel.includes(kernelPragma))
    throw new Error('Missing pragma entry fixture anchors.');

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-variant-pragma-entries-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(assets, 'PragmaEntries.shader'), shader);
    for (const [suffix, profile] of [['BadVertex', 1], ['BadFragment', 2], ['OrdinaryInclude', 3]]) {
        const profileSource = shader.replace(shaderName, shaderName + suffix).replace(define, '#define ADA_ENTRY_PROFILE ' + profile);
        writeFileSync(join(assets, 'PragmaEntries' + suffix + '.shader'), profileSource);
    }
    copyFileSync(join(__dirname, 'EntryPragmas.hlsl'), join(assets, 'EntryPragmas.hlsl'));
    writeFileSync(join(assets, 'PragmaKernel.compute'), kernel);
    writeFileSync(join(assets, 'PragmaKernelMissing.compute'),
        kernel.replace(kernelPragma, '#pragma kernel MissingKernel ADA_KERNEL_VALUE=17'));
    copyFileSync(join(__dirname, 'VariantPragmaEntriesSmoke.cs'), join(assets, 'Editor', 'VariantPragmaEntriesSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'VariantPragmaEntriesSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        'UNITY_VARIANT_PRAGMA_ENTRIES_DEVICE ' + version + ' Metal',
        'UNITY_VARIANT_PRAGMA_ENTRIES_SHADER PragmaEntries RGBA=0,255,0,255',
        'UNITY_VARIANT_PRAGMA_ENTRIES_REJECT PragmaEntriesBadVertex MissingVertex',
        'UNITY_VARIANT_PRAGMA_ENTRIES_REJECT PragmaEntriesBadFragment MissingFragment',
        'UNITY_VARIANT_PRAGMA_ENTRIES_COMPUTE MainKernel value=17',
        'UNITY_VARIANT_PRAGMA_ENTRIES_REJECT PragmaKernelMissing MissingKernel',
        'UNITY_VARIANT_PRAGMA_ENTRIES_PASS ' + version,
    ];
    for (const entry of expected) {
        if (!lines.includes(entry)) throw new Error('Missing expected Unity result: ' + entry);
    }
    if (!lines.some(line => /^UNITY_VARIANT_PRAGMA_ENTRIES_ORDINARY (IGNORED|HONORED) /.test(line)))
        throw new Error('Missing regular include observation.');
    for (const line of lines.filter(line => line.startsWith('UNITY_VARIANT_PRAGMA_ENTRIES_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
