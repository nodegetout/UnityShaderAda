const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, flag, ...extra] = process.argv.slice(2);
const input = process.env.ADA_INCLUDE_GUARD_FIXTURE;
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') || !input ||
    (flag !== undefined && flag !== '-noUpm') || extra.length) {
    throw new Error('Usage: ADA_INCLUDE_GUARD_FIXTURE=/host/export node tests/unity-include-guard-format/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const original = readFileSync(resolve(input, 'Guard.original.hlsl'), 'utf8');
const formatted = readFileSync(resolve(input, 'Guard.formatted.hlsl'), 'utf8');
assert.notEqual(original, formatted, 'The host should export original and changed source');
const removeIndent = source => source.replace(/^[ \t]+/gm, '');
assert.equal(removeIndent(formatted), removeIndent(original), 'Host formatting must change only leading indentation');
assert.match(original, /#ifndef ADA_INCLUDE_GUARD_FIXTURE/);
assert.match(original, /CBUFFER_START\(UnityPerMaterial\)/);
assert.match(original, /float GetValue\(\)/);

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-include-guard-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');
try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    copyFileSync(join(__dirname, 'IncludeGuardSmoke.cs'), join(assets, 'Editor', 'IncludeGuardSmoke.cs'));
    writeFileSync(join(assets, 'Guard.original.hlsl'), original);
    writeFileSync(join(assets, 'Guard.formatted.hlsl'), formatted);
    const shader = readFileSync(join(__dirname, 'IncludeGuard.shader'), 'utf8');
    writeFileSync(join(assets, 'IncludeGuardOriginal.shader'), shader);
    writeFileSync(join(assets, 'IncludeGuardFormatted.shader'), shader.replace('IncludeGuardOriginal', 'IncludeGuardFormatted')
        .replaceAll('Guard.original.hlsl', 'Guard.formatted.hlsl'));

    const args = ['-batchmode', '-projectPath', project, '-executeMethod', 'IncludeGuardSmoke.Run', '-logFile', log,
        ...(flag ? ['-noUpm', '-quit'] : [])];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    const report = readFileSync(log, 'utf8');
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));
    const lines = report.split(/\r?\n/);
    for (const name of ['IncludeGuardOriginal', 'IncludeGuardFormatted']) {
        for (const expected of ['USE_ALT=0 RGBA=255,0,255,255', 'USE_ALT=1 RGBA=0,255,0,255']) {
            const marker = 'UNITY_INCLUDE_GUARD_FORMAT_CASE ' + name + ' ' + expected;
            assert.ok(lines.includes(marker), marker);
            console.log(marker);
        }
    }
    const pass = 'UNITY_INCLUDE_GUARD_FORMAT_PASS ' + version;
    assert.ok(lines.includes(pass), pass);
    console.log(pass);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Unity project and logs retained at ' + temp);
    throw error;
}
