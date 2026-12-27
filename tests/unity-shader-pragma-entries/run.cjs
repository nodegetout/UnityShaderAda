const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-shader-pragma-entries/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const unity7 = version.startsWith('7000.');
const valid = readFileSync(join(__dirname, 'SurfaceEntries.shader'), 'utf8');
const shaderPath = 'Hidden/UnityShaderAda/SurfaceEntries';
const pragma = '#pragma surface Paint Lambert vertex:Adjust finalcolor:Tint';
if (!valid.includes(pragma) || !valid.includes(shaderPath)) throw new Error('Missing intended Surface Shader fixture anchors.');

const profiles = [
    ['BadSurfaceMain', pragma.replace(' Paint ', ' MissingPaint ')],
    ['BadSurfaceVertex', pragma.replace('vertex:Adjust', 'vertex:MissingAdjust')],
    ['BadSurfaceFinal', pragma.replace('finalcolor:Tint', 'finalcolor:MissingTint')],
];

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-shader-pragma-entries-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(assets, 'SurfaceEntries.shader'), valid);
    if (!unity7) {
        for (const [name, badPragma] of profiles) {
            const source = valid.replace(shaderPath, 'Hidden/UnityShaderAda/' + name).replace(pragma, badPragma);
            writeFileSync(join(assets, name + '.shader'), source);
        }
    }
    copyFileSync(join(__dirname, 'SurfaceEntriesSmoke.cs'), join(assets, 'Editor', 'SurfaceEntriesSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'SurfaceEntriesSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const outcomes = unity7 ? [['SurfaceEntries', 'UNSUPPORTED']] :
        [['SurfaceEntries', 'COMPILED'], ...profiles.map(([name]) => [name, 'REJECTED'])];
    for (const [name, status] of outcomes) {
        for (const diagnostic of lines.filter(line => line.startsWith('UNITY_SURFACE_ENTRIES_COMPILER ' + name + ' ')))
            console.log(diagnostic);
        const prefix = 'UNITY_SURFACE_ENTRIES_CASE ' + name + ' ' + status + ' ';
        const result = lines.find(line => line.startsWith(prefix));
        if (!result) throw new Error('Missing expected Unity result: ' + prefix);
        console.log(result);
    }
    const marker = 'UNITY_SURFACE_ENTRIES_PASS ' + version;
    if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    console.log(marker);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
