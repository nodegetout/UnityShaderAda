const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const originalPath = join(__dirname, 'StageKeywords.shader');
const selected = process.env.ADA_STAGE_KEYWORD_FIXTURE;
const selectedPath = selected && resolve(selected);
const fixturePath = selectedPath && statSync(selectedPath).isDirectory()
    ? join(selectedPath, 'StageKeywords.shader')
    : selectedPath || originalPath;
const shader = readFileSync(fixturePath);
if (!shader.equals(readFileSync(originalPath)))
    throw new Error('The exported StageKeywords.shader must match the checked-in fixture byte-for-byte.');
console.log((selected ? 'VS Code stage keyword fixture: ' : 'Checked-in fixture: ') + fixturePath);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-variant-stage-keywords-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(assets, 'StageKeywords.shader'), shader);
    copyFileSync(join(__dirname, 'StageKeywordsSmoke.cs'), join(assets, 'Editor', 'StageKeywordsSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'StageKeywordsSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const device = 'UNITY_STAGE_KEYWORDS_DEVICE ' + version + ' Metal';
    if (!lines.includes(device)) throw new Error('Missing expected Unity Metal device: ' + device);
    console.log(device);
    for (const label of ['none', 'vertex', 'fragment', 'both']) {
        const prefix = 'UNITY_STAGE_KEYWORDS_CASE ' + label + ' ';
        const matching = lines.filter(line => line.startsWith(prefix));
        if (matching.length !== 1) throw new Error('Missing or ambiguous Unity observation: ' + label);
        console.log(matching[0]);
    }
    const marker = 'UNITY_STAGE_KEYWORDS_PASS ' + version;
    if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    console.log(marker);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
