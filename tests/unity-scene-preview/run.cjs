const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {centerPixel} = require('../unity-live-render/pixels.cjs');
const {runLiveHost} = require('../unity-live-host.cjs');

const urp = process.env.ADA_SCENE_URP === '1';
const urpEditor = '7000.0.0b2';
const [editor, version = urp ? urpEditor : '6000.7.1f1', ...extra] = process.argv.slice(2);
if (!editor || !fs.existsSync(editor) || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version) || extra.length)
    throw new Error('Usage: node tests/unity-scene-preview/run.cjs /path/to/Unity VERSION');
if (urp && version !== urpEditor)
    throw new Error('ADA_SCENE_URP=1 requires Unity ' + urpEditor + ' with built-in URP 17.7.0');

const extensionRoot = path.resolve(process.env.ADA_EXTENSION_ROOT || path.join(__dirname, '../..'));
const project = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-scene-preview-')));
const asset = 'Assets/PreviewScene.unity';
const active = 'Assets/ActiveScene.unity';
const shader = 'Assets/PreviewScene.shader';
const log = path.join(project, 'Editor.log');
const queue = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
const previewHost = process.env.ADA_LIVE_SCENE_HOST === '1';
const refreshHost = process.env.ADA_LIVE_SCENE_REFRESH_HOST === '1';
const audit = 'scene-preview-audit.json';
const write = (relative, content) => {
    const destination = path.join(project, relative);
    fs.mkdirSync(path.dirname(destination), {recursive: true});
    fs.writeFileSync(destination, content);
};
const hash = relative => createHash('sha256').update(fs.readFileSync(path.join(project, relative))).digest('hex');
const text = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const json = file => {
    const contents = text(file);
    return contents ? JSON.parse(contents) : undefined;
};

fs.cpSync(path.join(__dirname, 'Assets'), path.join(project, 'Assets'), {recursive: true});
write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version + '\n');
if (urp) {
    write('Packages/manifest.json', text(path.join(__dirname, '../unity7-urp-import/Packages/manifest.json')));
    write(shader, text(path.join(__dirname, 'URP/PreviewScene.shader')));
    write('Assets/Editor/ScenePreviewUrpSmoke.cs', text(path.join(__dirname, 'URP/ScenePreviewUrpSmoke.cs')));
} else {
    write('Packages/manifest.json', '{"dependencies":{}}\n');
}
fs.cpSync(path.join(extensionRoot, 'unity', 'com.nodegetout.unityshaderada'),
    path.join(project, 'Packages', 'com.nodegetout.unityshaderada'), {recursive: true});

if (refreshHost) {
    const bridge = 'Packages/com.nodegetout.unityshaderada/Editor/ShaderLiveBridge.cs';
    const implementation = text(path.join(project, bridge));
    const publish = 'Publish(Path.Combine(Responses, id + ".json"), response);';
    assert.ok(implementation.includes(publish));
    const auditRender = 'if (request.operation == "renderScene" && response.ok) ' +
        'Publish(Path.Combine(Queue, "' + audit + '"), response);';
    write(bridge, implementation.replace(publish, auditRender + '\n            ' + publish));
}

console.log('Project:', project);
console.log('Log:', log);
const unity = spawn(editor, ['-batchmode', '-projectPath', project,
    '-executeMethod', urp ? 'ScenePreviewUrpSmoke.Setup' : 'ScenePreviewSmoke.Setup', '-logFile', log], {stdio: 'ignore'});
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

async function main() {
    const heartbeat = await waitFor('bridge heartbeat', () => json(path.join(queue, 'status.json')), 90000);
    await waitFor('Scene fixture', () => text(log).includes('UNITY_ADA_SCENE_PREVIEW_READY'));
    if (urp) {
        const marker = 'UNITY_ADA_SCENE_URP_ACTIVE ' + urpEditor + ' 17.7.0 BuiltIn';
        await waitFor('active URP renderer', () => text(log).split(/\r?\n/).includes(marker));
        console.log(marker);
    }
    assert.match(heartbeat.session, /^[a-f0-9]{32}$/);
    const sourceFiles = [asset, active, shader, 'Assets/Red.mat', 'Assets/Blue.mat', 'Assets/Green.mat'];
    const before = new Map(sourceFiles.map(file => [file, hash(file)]));
    const request = async (operation, overrides = {}) => {
        const id = randomUUID().replaceAll('-', '');
        const file = path.join(queue, 'requests', id + '.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify({
            protocol: 1, id, session: heartbeat.session, operation,
            assetPath: asset, sourceSha256: before.get(asset), ...overrides,
        }));
        fs.renameSync(file + '.tmp', file);
        const response = await waitFor('Unity bridge response', () => json(path.join(queue, 'responses', id + '.json')));
        assert.equal(response.session, heartbeat.session);
        assert.equal(response.id, id);
        return response;
    };
    const expectUnchangedActiveScene = async () => {
        const reply = path.join(project, 'Temp', 'ScenePreviewGuardResponse');
        fs.rmSync(reply, {force: true});
        write('Temp/ScenePreviewGuardRequest', '');
        const state = await waitFor('live Scene state guard', () => text(reply));
        assert.equal(state, 'unchanged');
    };

    await expectUnchangedActiveScene();
    const collection = await request('sceneCameras');
    assert.equal(collection.ok, true, collection.error);
    assert.equal(collection.cameras.length, 2);
    const red = collection.cameras.find(camera => camera.name === 'Red Camera');
    const blue = collection.cameras.find(camera => camera.name === 'Blue Camera');
    for (const camera of [red, blue]) {
        assert.equal(typeof camera?.id, 'string');
        assert.ok(camera.id.length > 0);
        assert.ok(camera.hierarchyPath.includes('Preview Cameras'), camera.hierarchyPath);
        assert.ok(camera.hierarchyPath.endsWith(camera.name), camera.hierarchyPath);
    }
    assert.notEqual(red.id, blue.id);
    await expectUnchangedActiveScene();

    const expectRender = async (camera, expectedPixel) => {
        const response = await request('renderScene', {cameraId: camera.id});
        assert.equal(response.ok, true, response.error);
        assert.equal(response.cameraId, camera.id);
        const pixel = centerPixel(response.preview);
        assert.deepEqual(pixel, expectedPixel, camera.name);
        console.log('ADA_SCENE_PIXEL', camera.name, JSON.stringify(pixel));
        return response.preview.pngBase64;
    };
    const redPng = await expectRender(red, [255, 0, 0, 255]);
    const bluePng = await expectRender(blue, [0, 0, 255, 255]);
    assert.notEqual(redPng, bluePng);
    await expectUnchangedActiveScene();

    for (const [operation, overrides] of [
        ['sceneCameras', {assetPath: 'Assets/../Assets/PreviewScene.unity'}],
        ['sceneCameras', {sourceSha256: 'invalid'}],
        ['sceneCameras', {sourceSha256: '0'.repeat(64)}],
        ['sceneCameras', {cameraId: red.id}],
        ['renderScene', {cameraId: 'not a camera'}],
        ['renderScene', {cameraId: '9999:0'}],
        ['renderScene', {cameraId: red.id, sourceSha256: '0'.repeat(64)}],
        ['renderScene', {cameraId: red.id, passIndex: 0}],
    ]) {
        const rejected = await request(operation, overrides);
        assert.equal(rejected.ok, false, JSON.stringify(overrides));
        assert.ok(!rejected.preview?.pngBase64);
        assert.ok(rejected.error, JSON.stringify(overrides));
    }
    if (previewHost || refreshHost) {
        process.env.ADA_UNITY_SCENE_RED_CAMERA_ID = red.id;
        process.env.ADA_UNITY_SCENE_BLUE_CAMERA_ID = blue.id;
    }
    if (previewHost) await runLiveHost(project, 'unity-scene-preview.cjs', extensionRoot);
    if (refreshHost) {
        fs.rmSync(path.join(queue, audit), {force: true});
        await runLiveHost(project, 'unity-scene-preview-refresh.cjs', extensionRoot);
    }
    await expectUnchangedActiveScene();
    for (const [file, original] of before) assert.equal(hash(file), original, file);
    console.log('ADA_CHECK Scene Camera preview pixels, isolation from the active Scene, request guards, and unchanged sources.');
}

main().catch(error => {
    console.error(error);
    console.error(text(log).split('\n').slice(-65).join('\n'));
    process.exitCode = 1;
}).finally(async () => {
    if (stopped) return;
    unity.kill('SIGTERM');
    for (let retry = 0; retry < 50 && !stopped; retry++) await delay(100);
    if (!stopped) unity.kill('SIGKILL');
});
