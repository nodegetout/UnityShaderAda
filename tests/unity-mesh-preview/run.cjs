const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {centerPixel} = require('../unity-live-render/pixels.cjs');
const {runLiveHost} = require('../unity-live-host.cjs');

const urp = process.env.ADA_MESH_URP === '1';
const urpEditor = '7000.0.0b2';
const [editor, version = urp ? urpEditor : '6000.7.1f1', ...extra] = process.argv.slice(2);
if (!editor || !fs.existsSync(editor) || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version) || extra.length)
    throw new Error('Usage: node tests/unity-mesh-preview/run.cjs /path/to/Unity VERSION');
if (urp && version !== urpEditor)
    throw new Error('ADA_MESH_URP=1 requires Unity ' + urpEditor + ' with built-in URP 17.7.0');

const extensionRoot = path.resolve(process.env.ADA_EXTENSION_ROOT || path.join(__dirname, '../..'));
const project = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-mesh-preview-')));
const asset = 'Assets/PreviewMesh.shader';
const meshAsset = 'Assets/Shapes.asset';
const materialAsset = 'Assets/Cyan.mat';
const log = path.join(project, 'Editor.log');
const queue = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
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
    write(asset, text(path.join(__dirname, 'URP/PreviewMesh.shader')));
    write('Assets/Editor/MeshPreviewUrpSmoke.cs', text(path.join(__dirname, 'URP/MeshPreviewUrpSmoke.cs')));
} else {
    write('Packages/manifest.json', '{"dependencies":{}}\n');
}
fs.cpSync(path.join(extensionRoot, 'unity', 'com.nodegetout.unityshaderada'),
    path.join(project, 'Packages', 'com.nodegetout.unityshaderada'), {recursive: true});

console.log('Project:', project);
console.log('Log:', log);
const unity = spawn(editor, ['-batchmode', '-projectPath', project,
    '-executeMethod', urp ? 'MeshPreviewUrpSmoke.Setup' : 'MeshPreviewSmoke.Setup', '-logFile', log], {stdio: 'ignore'});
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
    await waitFor('Mesh fixture', () => text(log).includes('UNITY_ADA_MESH_PREVIEW_READY'));
    if (urp) {
        const active = 'UNITY_ADA_MESH_URP_ACTIVE ' + urpEditor + ' 17.7.0 BuiltIn';
        await waitFor('active URP renderer', () => text(log).split(/\r?\n/).includes(active));
        console.log(active);
    }
    assert.match(heartbeat.session, /^[a-f0-9]{32}$/);
    const before = new Map([asset, meshAsset, materialAsset].map(file => [file, hash(file)]));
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
    const meshIdentity = {assetPath: meshAsset, sha256: before.get(meshAsset)};
    const enumeration = await request('meshes', {mesh: meshIdentity});
    assert.equal(enumeration.ok, true, enumeration.error);
    assert.equal(enumeration.sourceSha256, before.get(asset));
    assert.equal(enumeration.mesh.assetPath, meshIdentity.assetPath);
    assert.equal(enumeration.mesh.sha256, meshIdentity.sha256);
    assert.equal(enumeration.meshes.length, 2);
    const mainMesh = enumeration.meshes.find(mesh => mesh.isMain === true)
        ?? enumeration.meshes.find(mesh => mesh.subMeshCount === 2);
    const extraMesh = enumeration.meshes.find(mesh => mesh.name === 'Extra Shape');
    assert.equal(mainMesh?.subMeshCount, 2);
    assert.equal(extraMesh?.subMeshCount, 1);
    assert.match(mainMesh.localId, /^-?\d+$/);
    assert.match(extraMesh.localId, /^-?\d+$/);
    assert.notEqual(mainMesh.localId, extraMesh.localId);

    const assetMesh = (localId, subMeshIndex) => ({...meshIdentity, localId, subMeshIndex});
    const red = [255, 0, 0, 255];
    const cyan = [0, 255, 255, 255];
    const defaultCamera = {azimuth: 25, elevation: 20, fieldOfView: 32};
    const expectRender = async (mesh, camera, material) => {
        const response = await request('renderMesh', {mesh, camera, ...material});
        assert.equal(response.ok, true, response.error);
        assert.equal(response.compiled, true);
        assert.equal(response.sourceSha256, before.get(asset));
        assert.deepEqual(response.camera, camera ?? defaultCamera);
        assert.equal(response.mesh.subMeshIndex, mesh.subMeshIndex);
        if (mesh.assetPath) {
            assert.equal(response.mesh.assetPath, mesh.assetPath);
            assert.equal(response.mesh.sha256, mesh.sha256);
            assert.equal(response.mesh.localId, mesh.localId);
        } else {
            assert.equal(response.mesh.primitive, mesh.primitive);
        }
        if (material) {
            assert.equal(response.materialAssetPath, material.materialAssetPath);
            assert.equal(response.materialSha256, material.materialSha256);
        }
        assert.deepEqual(centerPixel(response.preview), material ? cyan : red);
        return response.preview.pngBase64;
    };

    const primitives = [];
    for (const primitive of ['sphere', 'cube', 'quad']) {
        primitives.push(await expectRender({primitive, subMeshIndex: 0}));
    }
    assert.equal(new Set(primitives).size, 3);
    const first = assetMesh(mainMesh.localId, 0);
    const second = assetMesh(mainMesh.localId, 1);
    const firstImage = await expectRender(first);
    assert.notEqual(firstImage, await expectRender(second), 'different submesh');
    assert.notEqual(firstImage, await expectRender(assetMesh(extraMesh.localId, 0)), 'different Mesh subasset');
    assert.notEqual(firstImage, await expectRender(first, {...defaultCamera, azimuth: 65, elevation: 0}), 'explicit orbit angle');
    assert.notEqual(firstImage, await expectRender(first, {...defaultCamera, fieldOfView: 48}), 'explicit field of view');
    assert.notEqual(firstImage, await expectRender(first, undefined, {
        materialAssetPath: materialAsset, materialSha256: before.get(materialAsset),
    }), 'saved material');

    for (const [operation, overrides] of [
        ['meshes', {mesh: meshIdentity, passIndex: 0}],
        ['meshes', {mesh: {...meshIdentity, sha256: '0'.repeat(64)}}],
        ['renderMesh', {mesh: first, passIndex: 0}],
        ['renderMesh', {mesh: {...meshIdentity, subMeshIndex: 0}}],
        ['renderMesh', {mesh: assetMesh(mainMesh.localId, 2)}],
        ['renderMesh', {mesh: {...first, sha256: '0'.repeat(64)}}],
        ['renderMesh', {mesh: {primitive: 'sphere', subMeshIndex: 1}}],
    ]) {
        const rejected = await request(operation, overrides);
        assert.equal(rejected.ok, false, JSON.stringify(overrides));
        assert.ok(!rejected.preview?.pngBase64);
        assert.ok(rejected.error, JSON.stringify(overrides));
    }

    if (process.env.ADA_LIVE_MESH_HOST === '1') {
        process.env.ADA_UNITY_MESH_MAIN_LOCAL_ID = mainMesh.localId;
        process.env.ADA_UNITY_MESH_EXTRA_LOCAL_ID = extraMesh.localId;
        await runLiveHost(project, 'unity-mesh-preview.cjs', extensionRoot);
    }
    for (const [file, original] of before) assert.equal(hash(file), original, file);
    console.log('ADA_CHECK Mesh preview primitives, submeshes, Mesh subassets, camera angles and FOV, saved Material, rejection guards and unchanged sources.');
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
