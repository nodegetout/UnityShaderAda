const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-variant-keyword-conflicts/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const originalPath = join(__dirname, 'KeywordConflicts.shader');
const selected = process.env.ADA_KEYWORD_CONFLICT_FIXTURE;
const selectedPath = selected && resolve(selected);
const fixturePath = selectedPath && statSync(selectedPath).isDirectory()
    ? join(selectedPath, 'KeywordConflicts.shader')
    : selectedPath || originalPath;
const original = readFileSync(originalPath);
const shader = readFileSync(fixturePath);
if (!shader.equals(original))
    throw new Error('The exported KeywordConflicts.shader must match the checked-in fixture byte-for-byte.');
console.log((selected ? 'VS Code keyword conflict fixture: ' : 'Checked-in fixture: ') + fixturePath);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-variant-keyword-conflicts-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(assets, 'KeywordConflicts.shader'), shader);
    copyFileSync(join(__dirname, 'KeywordConflictSmoke.cs'), join(assets, 'Editor', 'KeywordConflictSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'KeywordConflictSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const device = lines.find(line => line.startsWith('UNITY_KEYWORD_CONFLICT_DEVICE '));
    if (!device) throw new Error('Missing Unity graphics device');
    console.log(device);
    for (const pass of ['FirstOrder', 'SecondOrder']) {
        for (const order of ['none', 'first', 'second', 'first-second', 'second-first']) {
            const prefix = 'UNITY_KEYWORD_CONFLICT_CASE ' + pass + ' ' + order + ' ';
            const matching = lines.filter(line => line.startsWith(prefix));
            if (matching.length !== 1) throw new Error('Missing or ambiguous Unity observation: ' + prefix);
            console.log(matching[0]);
        }
    }
    const marker = 'UNITY_KEYWORD_CONFLICT_PASS ' + version;
    if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    console.log(marker);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
