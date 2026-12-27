const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {files} = require('./fixtures.cjs');

const [executable, version, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-compound-overloads/run.cjs /path/to/Unity editorVersion');
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-compound-overloads-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), `m_EditorVersion: ${version}\n`);
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, source] of Object.entries(files)) writeFileSync(join(assets, file), source);
    const smoke = 'CompoundOverloadsSmoke.cs';
    copyFileSync(join(__dirname, smoke), join(assets, 'Editor', smoke));

    const args = [
        '-batchmode', '-force-metal', '-noUpm', '-projectPath', project,
        '-executeMethod', 'CompoundOverloadsSmoke.Run', '-quit', '-logFile', log,
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = [
        `UNITY_COMPOUND_OVERLOADS_DEVICE ${version} Metal`,
        'UNITY_COMPOUND_OVERLOADS_COMPUTE 143',
        'UNITY_COMPOUND_OVERLOADS_SHADER 143',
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
