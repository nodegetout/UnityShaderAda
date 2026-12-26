const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');
const {test} = require('node:test');
const {isUnityLiveScenePath, requestUnityLive, unityLiveSceneHash} = require('../out/unityLiveClient');

const assetPath = 'Assets/Scenes/Fixture Scene.unity';
const source = 'scene fixture';
const sourceSha256 = createHash('sha256').update(source).digest('hex');
const session = 'a'.repeat(32);
const listing = {assetPath, sourceSha256, operation: 'sceneCameras'};
const cameraId = '0/2/3:0';
const rendering = {assetPath, sourceSha256, operation: 'renderScene', cameraId};
const cameras = [
    {id: cameraId, name: 'Game Camera', hierarchyPath: 'Rig/Look At/Game Camera'},
    {id: '999999:999999', name: '相机', hierarchyPath: '另一个/相机'},
];

function preview(colorType) {
    const framed = Buffer.from('89504e470d0a1a0a0000000d494844520000008000000080080600000000000000'
        + '00000001494441547800000000' + '0000000049454e44ae426082', 'hex');
    framed[25] = colorType;
    return {width: 128, height: 128, pngBase64: framed.toString('base64')};
}

async function fixture(t) {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-scene-client-'));
    t.after(() => fs.rm(project, {recursive: true, force: true}));
    const bridge = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
    const requests = path.join(bridge, 'requests');
    const responses = path.join(bridge, 'responses');
    await fs.mkdir(path.join(project, 'Assets', 'Scenes'), {recursive: true});
    await fs.mkdir(requests, {recursive: true});
    await fs.mkdir(responses);
    await fs.writeFile(path.join(project, assetPath), source);
    await fs.writeFile(path.join(bridge, 'status.json'), JSON.stringify({protocol: 1, session, time: Date.now()}));
    return {
        project,
        request(args, timeoutMs = 2000) { return requestUnityLive(project, args, {timeoutMs}); },
        async reply(data, checkRequest) {
            for (let attempt = 0; attempt < 120; attempt++) {
                const filename = (await fs.readdir(requests)).find(name => name.endsWith('.json'));
                if (filename) {
                    const request = JSON.parse(await fs.readFile(path.join(requests, filename), 'utf8'));
                    checkRequest?.(request);
                    const staged = path.join(responses, filename + '.tmp');
                    await fs.writeFile(staged, JSON.stringify({protocol: 1, id: request.id, session, assetPath,
                        sourceSha256, ok: true, ...data}));
                    await fs.rename(staged, path.join(responses, filename));
                    return;
                }
                await sleep(5);
            }
            assert.fail('Unity scene request not published');
        },
        async assertClean() {
            assert.deepEqual(await fs.readdir(requests), []);
            assert.deepEqual(await fs.readdir(responses), []);
        },
    };
}

test('confines scene preview to bounded regular .unity files and rejects unsupported request fields', async t => {
    const env = await fixture(t);
    assert.equal(isUnityLiveScenePath(assetPath), true);
    assert.equal(isUnityLiveScenePath('Assets/Scenes/Fixture.UNITY'), true);
    assert.equal(await unityLiveSceneHash(env.project, assetPath), sourceSha256);

    await fs.mkdir(path.join(env.project, 'Assets', 'Directory.unity'));
    await fs.writeFile(path.join(env.project, 'Assets', 'TooLarge.unity'), '');
    await fs.truncate(path.join(env.project, 'Assets', 'TooLarge.unity'), 64 * 1024 * 1024 + 1);
    await fs.writeFile(path.join(env.project, 'Private.unity'), source);
    await fs.symlink(path.join(env.project, 'Private.unity'), path.join(env.project, 'Assets', 'Link.unity'), 'file');
    await fs.symlink(path.join(env.project, 'Assets', 'Scenes'), path.join(env.project, 'Assets', 'Linked'), 'junction');
    for (const file of [
        'Assets/../Private.unity', 'Assets/Scenes/./Fixture Scene.unity', 'Assets/Scenes\\Fixture Scene.unity',
        'Assets/Scenes/fixture.scene', 'Packages/Scene.unity', 'Assets/Scenes/Bad\u0000.unity',
        'Assets/Link.unity', 'Assets/Directory.unity', 'Assets/TooLarge.unity', 'Assets/Linked/Fixture Scene.unity',
    ]) {
        await assert.rejects(unityLiveSceneHash(env.project, file), /invalid|unsafe/i);
        await assert.rejects(env.request({...listing, assetPath: file}, 100), /invalid|unsafe/i);
        await env.assertClean();
    }
    for (const args of [listing, rendering]) {
        for (const override of [
            {sourceSha256: undefined}, {sourceSha256: 'A'.repeat(64)}, {passIndex: 0}, {keywords: []},
            {materialAssetPath: 'Assets/Test.mat'}, {materialSha256: 'a'.repeat(64)},
            {mesh: {primitive: 'quad', subMeshIndex: 0}}, {camera: {azimuth: 25, elevation: 20, fieldOfView: 32}},
        ]) {
            await assert.rejects(env.request({...args, ...override}, 100), /invalid.*request/i);
            await env.assertClean();
        }
    }
    await assert.rejects(env.request({...listing, cameraId}, 100), /scene request/i);
    for (const id of [undefined, '', 0, '0', ':0', '0:', '0/-2:0', '0/02:0', '0/2:01', '0//2:0',
        '1000000:0', '0:1000000', '0:0\r', '0/'.repeat(32) + '0:0']) {
        await assert.rejects(env.request({...rendering, cameraId: id}, 100), /scene request/i);
        await env.assertClean();
    }
});

test('validates scene camera lists, identity echoes and RGB/RGBA renders without a compiled flag', async t => {
    const env = await fixture(t);
    const enumerating = env.request(listing);
    await env.reply({cameras, cameraId: ''}, request => {
        assert.equal(request.operation, 'sceneCameras');
        assert.equal(request.assetPath, assetPath);
        assert.equal(request.sourceSha256, sourceSha256);
        assert.equal(request.cameraId, undefined);
        assert.equal(request.camera, undefined);
        assert.equal(request.mesh, undefined);
    });
    assert.deepEqual((await enumerating).cameras, cameras);
    await env.assertClean();

    const badLists = [
        undefined, null, {}, [cameras[0], cameras[0]],
        [{...cameras[0], id: '0/01:0'}], [{...cameras[0], id: 42}],
        [{...cameras[0], name: 'bad\nname'}], [{...cameras[0], name: ''}],
        [{...cameras[0], hierarchyPath: null}], [{...cameras[0], hierarchyPath: 'x'.repeat(1025)}],
        Array.from({length: 65}, (_, index) => ({...cameras[0], id: index + ':0'})),
    ];
    for (const bad of badLists) {
        const rejection = assert.rejects(env.request(listing), /scene camera list/i);
        await env.reply({cameras: bad});
        await rejection;
        await env.assertClean();
    }
    const error = env.request(listing);
    await env.reply({ok: false, sourceSha256: '', error: 'The scene could not be loaded.'});
    assert.equal((await error).error, 'The scene could not be loaded.');
    await env.assertClean();

    for (const colorType of [2, 6]) {
        const id = colorType === 2 ? cameraId : '999999/'.repeat(31) + '999999:999999';
        const request = env.request({...rendering, cameraId: id});
        await env.reply({cameraId: id, cameras: [], preview: preview(colorType)}, payload => {
            assert.equal(payload.operation, 'renderScene');
            assert.equal(payload.cameraId, id);
            assert.equal(payload.passIndex, undefined);
        });
        const result = await request;
        assert.equal(result.cameraId, id);
        assert.deepEqual(result.preview, preview(colorType));
        assert.equal(result.compiled, undefined);
        await env.assertClean();
    }
    for (const override of [
        {cameraId: undefined}, {cameraId: ''}, {cameraId: '0:0'}, {cameraId: '00:0'},
        {sourceSha256: 'b'.repeat(64)}, {assetPath: 'Assets/Another.unity'},
        {preview: undefined}, {preview: preview(0)}, {cameras},
    ]) {
        const rejection = assert.rejects(env.request(rendering), /invalid Unity bridge/i);
        await env.reply({cameraId, preview: preview(2), ...override});
        await rejection;
        await env.assertClean();
    }
    assert.equal(await fs.readFile(path.join(env.project, assetPath), 'utf8'), source);
});
