const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-return-members/run.cjs /path/to/Unity editorVersion [-noUpm]');
}

const selected = process.env.ADA_RETURN_MEMBERS_FIXTURE;
const fixtureDirectory = selected ? resolve(selected) : join(__dirname, 'Assets');
console.log((selected ? 'VS Code rename fixture: ' : 'Checked-in fixture: ') + fixtureDirectory);
const fixtures = ['ReturnMembers.shader', 'ReturnPayload.hlsl'].map(file =>
    readFileSync(join(fixtureDirectory, file)));
if (selected) {
    const [shader, include] = fixtures.map(contents => contents.toString('utf8'));
    if (!/^\s*float4\s+renamedNestedTint\s*;/m.test(include) ||
        !/BuildPayload\(2\.0\)\.inner\.renamedNestedTint\b/.test(shader)) {
        throw new Error('Expected the renamedNestedTint declaration and consumer in the VS Code fixture.');
    }
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-return-members-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    const [shader, include] = fixtures;
    writeFileSync(join(assets, 'ReturnMembers.shader'), shader);
    writeFileSync(join(assets, 'ReturnPayload.hlsl'), include);
    copyFileSync(join(__dirname, 'ReturnMembersSmoke.cs'), join(assets, 'Editor', 'ReturnMembersSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'ReturnMembersSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['ReturnA', 'ReturnB'].map(name => `UNITY_HLSL_RETURN_MEMBERS_CHECK ${name}`);
    expected.push(`UNITY_HLSL_RETURN_MEMBERS_PASS ${version}`);
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
