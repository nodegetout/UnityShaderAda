const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {runLiveHost} = require('../unity-live-host.cjs');

const [editor, version = '6000.7.1f1'] = process.argv.slice(2);
if (!editor || !fs.existsSync(editor) || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version))
    throw new Error('Usage: node tests/unity-material-selection/run.cjs /path/to/Unity VERSION');

const conflicted = process.env.ADA_CONFLICTED_MATERIAL === '1';
const extensionRoot = process.env.ADA_EXTENSION_ROOT || path.resolve(__dirname, '../..');
const project = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-material-selection-')));
const asset = 'Assets/Selected.shader';
const log = path.join(project, 'Editor.log');
const queue = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
const write = (relative, content) => {
    const destination = path.join(project, relative);
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.writeFileSync(destination, content);
};
const hash = relative => createHash('sha256').update(fs.readFileSync(path.join(project, relative))).digest('hex');
fs.cpSync(path.join(__dirname, 'Assets'), path.join(project, 'Assets'), {recursive:true});
const shader = fs.readFileSync(path.join(project, asset), 'utf8');
if (conflicted) {
    const separate = '#pragma shader_feature_local _ SELECTED_RED\n        #pragma shader_feature_local _ SELECTED_BLUE';
    assert.ok(shader.includes(separate), 'Missing expected Material keyword fixture groups');
    write(asset, shader.replace(separate, '#pragma multi_compile_local _ SELECTED_RED SELECTED_BLUE'));
} else {
    write('Assets/Decoy.shader', shader.replace('SelectedMaterials', 'DecoyMaterial'));
}
write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version + '\n');
write('Packages/manifest.json', '{"dependencies":{}}\n');
fs.cpSync(path.join(extensionRoot, 'unity', 'com.nodegetout.unityshaderada'),
    path.join(project, 'Packages', 'com.nodegetout.unityshaderada'), {recursive:true});

console.log('Project:', project);
console.log('Log:', log);
const setup = conflicted ? 'MaterialSelectionSmoke.SetupConflicted' : 'MaterialSelectionSmoke.Setup';
const unity = spawn(editor, ['-batchmode', '-projectPath', project, '-executeMethod', setup, '-logFile', log], {stdio:'ignore'});
let stopped = false;
let spawnError;
unity.on('exit', () => { stopped = true; });
unity.on('error', error => { spawnError = error; });

async function waitFor(description, read, timeout = 30000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        if (spawnError) throw spawnError;
        if (stopped) throw new Error('Unity exited while waiting for ' + description);
        const result = read();
        if (result) return result;
        await delay(100);
    }
    throw new Error('Timed out waiting for ' + description);
}
const text = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const json = (file) => {
    const contents = text(file);
    return contents ? JSON.parse(contents) : undefined;
};

async function main() {
    const source = hash(asset);
    const heartbeat = await waitFor('bridge heartbeat', () => json(path.join(queue, 'status.json')), 90000);
    await waitFor('selection fixture', () => text(log).includes('UNITY_ADA_MATERIAL_SELECTION_READY'));
    assert.match(heartbeat.session, /^[a-f0-9]{32}$/);
    const materialBefore = hash('Assets/Direct asset.mat');
    const request = async (sourceSha256) => {
        const id = randomUUID().replaceAll('-', '');
        const file = path.join(queue, 'requests', id + '.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify({
            protocol: 1, id, session: heartbeat.session, assetPath: asset, operation: 'materials', sourceSha256
        }));
        fs.renameSync(file + '.tmp', file);
        const response = await waitFor('materials response', () => json(path.join(queue, 'responses', id + '.json')));
        assert.equal(response.session, heartbeat.session);
        assert.equal(response.id, id);
        return response;
    };

    const selection = await request(source);
    assert.equal(selection.ok, true, selection.error);
    assert.equal(selection.sourceSha256, source);
    const expected = conflicted ? [
        {name:'Direct asset', assetPath:'Assets/Direct asset.mat', keywords:['SELECTED_BLUE', 'SELECTED_RED']}
    ] : [
        {name:'Direct asset', assetPath:'Assets/Direct asset.mat', keywords:['SELECTED_RED']},
        {name:'Scene shared material', assetPath:'', keywords:['SELECTED_BLUE']}
    ];
    assert.deepEqual(selection.materials.sort((a,b) => a.name.localeCompare(b.name)), expected);
    const stale = await request('0'.repeat(64));
    assert.equal(stale.ok, false);
    assert.match(stale.error, /changed/);
    if (process.env.ADA_LIVE_HOST === '1') {
        await runLiveHost(project, conflicted ? 'unity-conflicted-material.cjs' : 'unity-material.cjs', extensionRoot);
    }
    write('Temp/ClearMaterialSmokeSelection', '');
    await waitFor('selection clear', () => text(log).includes('UNITY_ADA_MATERIAL_SELECTION_CLEARED'));
    const empty = await request(source);
    assert.equal(empty.ok, true, empty.error);
    assert.deepEqual(empty.materials, []);
    assert.equal(hash(asset), source);
    assert.equal(hash('Assets/Direct asset.mat'), materialBefore);
    console.log(conflicted
        ? 'ADA_CHECK Unity Material exposes both local keywords in a single group, rejects a stale hash and clears Selection; source and Material unchanged'
        : 'ADA_CHECK Unity materials selected asset and Renderer shared material, ignored duplicates and unrelated Shader, rejected stale hash and returned [] after clear; source and material unchanged');
}

main().catch(error => {
    console.error(error);
    console.error(text(log).split('\n').slice(-55).join('\n'));
    process.exitCode = 1;
}).finally(async () => {
    if (stopped) return;
    unity.kill('SIGTERM');
    for (let retry = 0; retry < 50 && !stopped; retry++) await delay(100);
    if (!stopped) unity.kill('SIGKILL');
});
