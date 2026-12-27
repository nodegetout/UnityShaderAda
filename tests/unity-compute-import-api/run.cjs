const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-compute-import-api/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const fixtures = ['Valid.compute', 'BadSibling.compute', 'ProbeBranch.hlsl', 'MissingEntry.compute', 'BrokenPragma.compute',
    'Editor/ComputeImportApiSmoke.cs'].map(file => [file, readFileSync(join(__dirname, 'Assets', file))]);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-compute-import-api-'));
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
    for (const profile of ['BadSibling', 'MissingEntry']) {
        const bytes = fixtures.find(([name]) => name === profile + '.compute')[1];
        writeFileSync(join(assets, profile + 'Support.compute'), bytes);
    }

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ComputeImportApiSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const prefix = 'UNITY_COMPUTE_IMPORT_API_';
    const markers = [
        'PUBLIC ComputeShader Boolean IsSupported(Int32)',
        'ASSET Valid loaded=True', 'GROUP Valid First threads=2,3,1', 'GROUP Valid Second threads=4,1,1',
        'KERNEL Valid Absent exists=False',
        'ASSET BadSibling loaded=True', 'COUNT BadSibling imported count=0',
        'KERNEL BadSibling Bad exists=True', 'INDEX BadSibling Bad index=1',
        'COUNT BadSibling Bad.FindKernel count=0', 'COUNT BadSibling Bad.GetKernelThreadGroupSizes count=2',
        'GROUP BadSibling Good threads=2,1,1',
        'SUPPORT BadSiblingSupport Good supported=True', 'SUPPORT BadSiblingSupport Bad supported=False',
        'MESSAGE BadSiblingSupport Bad.IsSupported Error Metal file=Assets/ProbeBranch.hlsl line=3 ' +
            "message=undeclared identifier 'UnknownOnlyInBadKernel' at kernel Bad details=<empty>",
        'ASSET MissingEntry loaded=True', 'COUNT MissingEntry imported count=0',
        'KERNEL MissingEntry Missing exists=True', 'COUNT MissingEntry Missing.FindKernel count=0',
        'SUPPORT MissingEntrySupport Missing supported=False',
        'MESSAGE MissingEntrySupport Missing.IsSupported Error Metal file= line=0 ' +
            "message=Did not find shader kernel 'Missing' to compile at kernel Missing details=<empty>",
        'ASSET BrokenPragma loaded=True', 'COUNT BrokenPragma imported count=1',
        'PASS ' + version + ' Metal',
    ];
    const importDiagnostic = version.startsWith('2022.3.') ? '26 file= line=0'
        : version.startsWith('7000.') ? '29 file=Assets/BrokenPragma.compute line=1' : '29 file= line=1';
    markers.push('MESSAGE BrokenPragma imported Error ' + importDiagnostic + ' message=Kernel name not provided details=<empty>');
    markers.push('KERNEL BrokenPragma Good exists=' + (version.startsWith('2022.3.') ? 'True' : 'False'));
    for (const marker of markers) {
        if (!lines.includes(prefix + marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const continuity = lines.filter(line => line === prefix + 'GROUP BadSibling Good threads=2,1,1');
    if (continuity.length !== 2) throw new Error('The good sibling must remain available after compiling the bad kernel.');
    for (const line of lines.filter(line => line.startsWith('UNITY_COMPUTE_IMPORT_API_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
