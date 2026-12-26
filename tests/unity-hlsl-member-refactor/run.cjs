const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, savedProject, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') || !savedProject ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-member-refactor/run.cjs /path/to/Unity editorVersion /path/to/retained-vscode-project [-noUpm]');
}

const originals = join(__dirname, '../hlsl-member-refactor/Assets');
const edited = join(resolve(savedProject), 'Assets');
const expectedEdits = {
    'FieldRefactorA.shader': [
        ['direct.tint =', 'direct.surfaceTint ='],
        ['return direct.tint +', 'return direct.surfaceTint +'],
        ['container.entries[1].tint =', 'container.entries[1].surfaceTint ='],
        ['return container.entries[1].tint;', 'return container.entries[1].surfaceTint;'],
    ],
    'FieldRefactorB.shader': [
        ['values[0].tint =', 'values[0].surfaceTint ='],
        ['return values[0].tint *', 'return values[0].surfaceTint *'],
    ],
    'SharedFields.hlsl': [
        ['float4 tint : TEXCOORD0;', 'float4 surfaceTint : TEXCOORD0;'],
        ['return input.tint;', 'return input.surfaceTint;'],
    ],
};

const savedFiles = Object.entries(expectedEdits).map(([file, edits]) => {
    let expected = readFileSync(join(originals, file), 'utf8');
    for (const [before, after] of edits) {
        assert.ok(expected.includes(before), `Missing fixture anchor in ${file}: ${before}`);
        assert.equal(expected.indexOf(before), expected.lastIndexOf(before), `Ambiguous fixture anchor in ${file}: ${before}`);
        expected = expected.replace(before, after);
    }
    const saved = readFileSync(join(edited, file));
    assert.ok(saved.equals(Buffer.from(expected)), `Unexpected saved rename contents: ${file}`);
    return [file, saved];
});

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-member-refactor-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    for (const [file, saved] of savedFiles) writeFileSync(join(assets, file), saved);
    copyFileSync(join(__dirname, 'MemberRefactorSmoke.cs'), join(assets, 'Editor', 'MemberRefactorSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'MemberRefactorSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['TintA', 'TintB', 'TintC'].map(name => `UNITY_HLSL_MEMBER_REFACTOR_CHECK ${name}`);
    expected.push(`UNITY_HLSL_MEMBER_REFACTOR_PASS ${version}`);
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
        console.log(marker);
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
