const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');
const {test} = require('node:test');
const {requestUnityLive} = require('../out/unityLiveClient');

test('publishes confined Unity requests, validates responses and cleans up on errors and cancellation', async t => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-live-client-'));
    t.after(() => fs.rm(project, {recursive: true, force: true}));
    const bridge = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
    const requests = path.join(bridge, 'requests');
    const responses = path.join(bridge, 'responses');
    const status = path.join(bridge, 'status.json');
    const assetPath = 'Assets/Sample.shader';
    const sourceSha256 = 'a'.repeat(64);
    const session = 'b'.repeat(32);
    await fs.mkdir(path.join(project, 'Assets'));
    await fs.writeFile(path.join(project, assetPath), 'shader fixture');
    await fs.mkdir(requests, {recursive: true});
    await fs.mkdir(responses);
    const setStatus = (time = Date.now(), currentSession = session) =>
        fs.writeFile(status, JSON.stringify({protocol: 1, session: currentSession, time}));
    const assertClean = async () => {
        assert.deepEqual(await fs.readdir(requests), []);
        assert.deepEqual(await fs.readdir(responses), []);
    };
    const args = {assetPath, operation: 'compile', passIndex: 1, keywords: ['FEATURE_ON'], sourceSha256};

    async function published() {
        for (let attempt = 0; attempt < 120; attempt++) {
            const latest = (await fs.readdir(requests)).find(name => name.endsWith('.json'));
            if (latest) return [latest, JSON.parse(await fs.readFile(path.join(requests, latest), 'utf8'))];
            await sleep(5);
        }
        throw new Error('request not published');
    }
    async function reply(name, data, override = {}) {
        const temp = path.join(responses, name + '.tmp');
        await fs.writeFile(temp, JSON.stringify({
            protocol: 1, id: data.id, session: data.session, assetPath, sourceSha256, ok: true,
            compiled: true, passes: [{index: 1, name: 'Forward', extra: 'ignore'}],
            diagnostics: [{file: assetPath, line: 11, message: 'Fixture warning', severity: 'warning'}],
            ...override,
        }));
        await fs.rename(temp, path.join(responses, name));
    }

    await setStatus();
    const success = requestUnityLive(project, args, {timeoutMs: 2000});
    const [name, payload] = await published();
    assert.equal(payload.session, session);
    assert.equal(payload.protocol, 1);
    assert.deepEqual(payload.keywords, ['FEATURE_ON']);
    assert.match(payload.id, /^[a-f0-9]{32}$/);
    await reply(name, payload);
    const result = await success;
    assert.ok(result.ok && result.compiled);
    assert.deepEqual(result.passes[0], {index: 1, name: 'Forward'});
    assert.equal(result.diagnostics[0].line, 11);
    await assertClean();

    const materialArgs = {assetPath, operation: 'materials', sourceSha256};
    const selected = requestUnityLive(project, materialArgs);
    const [materialName, materialRequest] = await published();
    assert.equal(materialRequest.operation, 'materials');
    assert.equal(materialRequest.sourceSha256, sourceSha256);
    await reply(materialName, materialRequest, {materials: [
        {name: 'Fixture', assetPath: 'Assets/Fixture.mat', keywords: ['FEATURE_ON'], extra: 'ignore'},
        {name: 'Scene material', assetPath: '', keywords: []}
    ]});
    assert.deepEqual((await selected).materials, [
        {name: 'Fixture', assetPath: 'Assets/Fixture.mat', keywords: ['FEATURE_ON']},
        {name: 'Scene material', assetPath: '', keywords: []}
    ]);
    await assertClean();

    const invalidLists = [
        undefined,
        [{name: 'Fixture', assetPath: 'Assets/../private.mat', keywords: []}],
        [{name: 'Fixture', assetPath: 'Assets/Fixture.mat', keywords: ['#define INVALID']}]
    ];
    for (const materials of invalidLists) {
        const invalid = assert.rejects(requestUnityLive(project, materialArgs), /Invalid Unity bridge material list/);
        const [filename, envelope] = await published();
        await reply(filename, envelope, {materials});
        await invalid;
        await assertClean();
    }

    const renderArgs = {...args, operation: 'render'};
    await assert.rejects(requestUnityLive(project, {...renderArgs, passIndex: undefined}), /Invalid Unity bridge request/);
    await assert.rejects(requestUnityLive(project, {...renderArgs, sourceSha256: undefined}), /Invalid Unity bridge request/);
    const framed = Buffer.from('89504e470d0a1a0a0000000d494844520000008000000080080600000000000000'
        + '00000001494441547800000000' + '0000000049454e44ae426082', 'hex');
    const preview = {width:128, height:128, pngBase64:framed.toString('base64')};
    const rendering = requestUnityLive(project, renderArgs);
    const [previewName, previewRequest] = await published();
    assert.equal(previewRequest.operation, 'render');
    await reply(previewName, previewRequest, {preview});
    assert.deepEqual((await rendering).preview, preview);
    await assertClean();
    for (const invalidPreview of [undefined, {...preview, width: 127}, {...preview, pngBase64: preview.pngBase64 + '\n'},
        {...preview, pngBase64: Buffer.from('not a PNG').toString('base64')}]) {
        const invalid = assert.rejects(requestUnityLive(project, renderArgs), /Invalid Unity bridge preview image/);
        const [filename, envelope] = await published();
        await reply(filename, envelope, {preview:invalidPreview});
        await invalid;
        await assertClean();
    }

    await setStatus(Date.now() - 9000);
    await assert.rejects(requestUnityLive(project, args), /heartbeat/);
    await setStatus(Date.now() + 9000);
    await assert.rejects(requestUnityLive(project, args), /heartbeat/);
    await setStatus();
    await assert.rejects(requestUnityLive(project, {...args, assetPath: 'Assets/../Escape.shader'}), /Invalid.*request/);
    await fs.symlink('Sample.shader', path.join(project, 'Assets', 'Link.shader'));
    await assert.rejects(requestUnityLive(project, {...args, assetPath: 'Assets/Link.shader'}), /Unsafe shader/);
    await assert.rejects(requestUnityLive(project, args, {timeoutMs: 20}), /timed out/);
    await assertClean();

    const controller = new AbortController();
    const cancelling = assert.rejects(requestUnityLive(project, args, {signal: controller.signal}), {name: 'AbortError'});
    await published();
    controller.abort();
    await cancelling;
    await assertClean();

    const failed = requestUnityLive(project, args);
    const [failedName, failedPayload] = await published();
    await reply(failedName, failedPayload, {ok: false, sourceSha256: '', error: 'Asset changed'});
    assert.equal((await failed).error, 'Asset changed');
    await assertClean();

    const mismatch = assert.rejects(requestUnityLive(project, args), /Invalid Unity bridge response/);
    const [wrongName, wrongPayload] = await published();
    await reply(wrongName, wrongPayload, {session: 'c'.repeat(32)});
    await mismatch;
    await assertClean();

    const switched = assert.rejects(requestUnityLive(project, args), /session changed/);
    const [oldName, oldPayload] = await published();
    await setStatus(Date.now(), 'c'.repeat(32));
    await reply(oldName, oldPayload);
    await switched;
    await assertClean();

    const unsafe = assert.rejects(requestUnityLive(project, args), /Unsafe Unity bridge file/);
    const [unsafeName] = await published();
    await fs.symlink(path.join(project, assetPath), path.join(responses, unsafeName));
    await unsafe;
    assert.equal(await fs.readFile(path.join(project, assetPath), 'utf8'), 'shader fixture');
    await assertClean();
});

test('validates render material asset requests and exact success echoes with legacy bridge compatibility', async t => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'unity-live-material-client-'));
    t.after(() => fs.rm(project, {recursive: true, force: true}));
    const bridge = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
    const requests = path.join(bridge, 'requests');
    const responses = path.join(bridge, 'responses');
    const assetPath = 'Assets/Sample.shader';
    const materialAssetPath = 'Assets/Materials/Preview Fixture.mat';
    const materialSha256 = 'd'.repeat(64);
    const sourceSha256 = 'a'.repeat(64);
    const session = 'b'.repeat(32);
    await fs.mkdir(path.join(project, 'Assets', 'Materials'), {recursive: true});
    await fs.mkdir(path.join(project, 'Assets', 'Directory.mat'));
    await fs.mkdir(path.join(project, 'Packages'));
    await fs.mkdir(requests, {recursive: true});
    await fs.mkdir(responses);
    await fs.writeFile(path.join(project, assetPath), 'shader fixture');
    await fs.writeFile(path.join(project, materialAssetPath), 'material fixture');
    await fs.writeFile(path.join(project, 'Packages', 'External.mat'), 'outside Assets');
    await fs.symlink(path.join(project, materialAssetPath), path.join(project, 'Assets', 'Link.mat'), 'file');
    await fs.symlink(path.join(project, 'Assets', 'Materials'), path.join(project, 'Assets', 'Linked'), 'junction');
    await fs.symlink(path.join(project, 'Packages'), path.join(project, 'Assets', 'Escaped'), 'junction');

    const framed = Buffer.from('89504e470d0a1a0a0000000d494844520000008000000080080600000000000000'
        + '00000001494441547800000000' + '0000000049454e44ae426082', 'hex');
    const preview = {width: 128, height: 128, pngBase64: framed.toString('base64')};
    const render = {assetPath, operation: 'render', passIndex: 1, keywords: ['FEATURE_ON'], sourceSha256};
    const withMaterial = {...render, materialAssetPath, materialSha256};
    const assertClean = async () => {
        assert.deepEqual(await fs.readdir(requests), []);
        assert.deepEqual(await fs.readdir(responses), []);
    };
    const heartbeat = () => fs.writeFile(path.join(bridge, 'status.json'),
        JSON.stringify({protocol: 1, session, time: Date.now()}));

    await heartbeat();
    for (const override of [
        {operation: 'compile'}, {operation: 'inspect'}, {operation: 'materials'},
        {materialAssetPath: undefined}, {materialSha256: undefined},
        {materialSha256: 'D'.repeat(64)}, {materialSha256: 'd'.repeat(63)}, {materialSha256: 'g'.repeat(64)},
        {materialAssetPath: 'Packages/External.mat'}, {materialAssetPath: 'Assets/../Packages/External.mat'},
        {materialAssetPath: 'Assets/Materials/./Preview Fixture.mat'}, {materialAssetPath: 'Assets//Preview Fixture.mat'},
        {materialAssetPath: 'Assets/Materials\\Preview Fixture.mat'}, {materialAssetPath: 'Assets/Materials/bad\u0000.mat'},
        {materialAssetPath: assetPath}, {materialAssetPath: 'Assets/Directory.mat'},
        {materialAssetPath: 'Assets/Missing.mat'}, {materialAssetPath: 'Assets/Link.mat'},
        {materialAssetPath: 'Assets/Linked/Preview Fixture.mat'}, {materialAssetPath: 'Assets/Escaped/External.mat'},
        {materialAssetPath: path.join(project, materialAssetPath)},
    ]) {
        await assert.rejects(requestUnityLive(project, {...withMaterial, ...override}, {timeoutMs: 100}),
            /invalid.*request|material|unsafe|ENOENT/i, JSON.stringify(override));
        await assertClean();
    }

    async function publishResponse(expectedMaterial, data = {}) {
        for (let attempt = 0; attempt < 120; attempt++) {
            const name = (await fs.readdir(requests)).find(file => file.endsWith('.json'));
            if (name) {
                const payload = JSON.parse(await fs.readFile(path.join(requests, name), 'utf8'));
                assert.equal(payload.operation, 'render');
                assert.equal(payload.materialAssetPath, expectedMaterial?.materialAssetPath);
                assert.equal(payload.materialSha256, expectedMaterial?.materialSha256);
                const staged = path.join(responses, name + '.tmp');
                await fs.writeFile(staged, JSON.stringify({protocol: 1, id: payload.id, session, assetPath, sourceSha256,
                    ok: true, compiled: true, preview, ...data}));
                await fs.rename(staged, path.join(responses, name));
                return;
            }
            await sleep(5);
        }
        assert.fail('Unity material request not published');
    }

    const echoed = {materialAssetPath, materialSha256};
    const success = requestUnityLive(project, withMaterial, {timeoutMs: 2000});
    await publishResponse(echoed, echoed);
    const result = await success;
    assert.equal(result.materialAssetPath, materialAssetPath);
    assert.equal(result.materialSha256, materialSha256);
    assert.deepEqual(result.preview, preview);
    await assertClean();

    for (const data of [
        {}, {materialAssetPath}, {materialSha256},
        {materialAssetPath: '', materialSha256: ''},
        {...echoed, materialAssetPath: 'Assets/Materials/Other.mat'},
        {...echoed, materialSha256: 'c'.repeat(64)},
    ]) {
        const rejected = assert.rejects(requestUnityLive(project, withMaterial, {timeoutMs: 2000}), /material/i);
        await publishResponse(echoed, data);
        await rejected;
        await assertClean();
    }

    for (const data of [{}, {materialAssetPath: '', materialSha256: ''}]) {
        const legacy = requestUnityLive(project, render, {timeoutMs: 2000});
        await publishResponse(undefined, data);
        assert.deepEqual((await legacy).preview, preview);
        await assertClean();
    }
    assert.equal(await fs.readFile(path.join(project, materialAssetPath), 'utf8'), 'material fixture');
});
