const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {centerPixel} = require('../unity-live-render/pixels.cjs');
const {runLiveHost} = require('../unity-live-host.cjs');

const [editor, version = '6000.7.1f1', ...extra] = process.argv.slice(2);
if (!editor || !fs.existsSync(editor) || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version) || extra.length)
    throw new Error('Usage: node tests/unity-live-material-preview/run.cjs /path/to/Unity VERSION');

const extensionRoot = path.resolve(process.env.ADA_EXTENSION_ROOT || path.join(__dirname, '../..'));
const project = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-material-preview-')));
const asset = 'Assets/PreviewMaterial.shader';
const other = 'Assets/Other.shader';
const plain = 'Assets/Plain.mat';
const featured = 'Assets/Featured.mat';
const texture = 'Assets/Green.asset';
const tinted = 'Assets/Tinted.mat';
const log = path.join(project, 'Editor.log');
const queue = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
const refreshHost = process.env.ADA_LIVE_MATERIAL_REFRESH_HOST === '1';
const audit = 'material-preview-audit.json';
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
write(other, text(path.join(project, asset)).replace('/LiveMaterialPreview"', '/LiveMaterialOther"'));
write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version + '\n');
write('Packages/manifest.json', '{"dependencies":{}}\n');
fs.cpSync(path.join(extensionRoot, 'unity', 'com.nodegetout.unityshaderada'),
    path.join(project, 'Packages', 'com.nodegetout.unityshaderada'), {recursive: true});

if (refreshHost) {
    const bridge = 'Packages/com.nodegetout.unityshaderada/Editor/ShaderLiveBridge.cs';
    const implementation = text(path.join(project, bridge));
    const publish = 'Publish(Path.Combine(Responses, id + ".json"), response);';
    assert.ok(implementation.includes(publish));
    write(bridge, implementation.replace(publish,
        'if (request.operation == "render" && response.ok) Publish(Path.Combine(Queue, "' + audit + '"), response);\n            ' + publish));
}

console.log('Project:', project);
console.log('Log:', log);
const unity = spawn(editor, ['-batchmode', '-projectPath', project,
    '-executeMethod', 'MaterialPreviewSmoke.Setup', '-logFile', log], {stdio: 'ignore'});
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
    await waitFor('preview material fixture', () => text(log).includes('UNITY_ADA_MATERIAL_PREVIEW_READY'));
    assert.match(heartbeat.session, /^[a-f0-9]{32}$/);
    const before = new Map([asset, other, plain, featured, tinted, texture].map(file => [file, hash(file)]));
    const request = async (overrides = {}) => {
        const id = randomUUID().replaceAll('-', '');
        const file = path.join(queue, 'requests', id + '.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify({
            protocol: 1, id, session: heartbeat.session, operation: 'render',
            assetPath: asset, sourceSha256: before.get(asset), passIndex: 0, ...overrides,
        }));
        fs.renameSync(file + '.tmp', file);
        const response = await waitFor('Unity bridge response', () => json(path.join(queue, 'responses', id + '.json')));
        assert.equal(response.session, heartbeat.session);
        assert.equal(response.id, id);
        return response;
    };
    const material = file => ({materialAssetPath: file, materialSha256: before.get(file)});
    const expectRender = async (overrides, pixel, keywords = []) => {
        const response = await request(overrides);
        assert.equal(response.ok, true, response.error);
        assert.equal(response.compiled, true);
        assert.equal(response.sourceSha256, before.get(asset));
        if (overrides.materialAssetPath) {
            assert.equal(response.materialAssetPath, overrides.materialAssetPath);
            assert.equal(response.materialSha256, overrides.materialSha256);
        }
        assert.deepEqual(response.keywords, keywords);
        assert.deepEqual(centerPixel(response.preview), pixel);
    };

    const selection = await request({operation: 'materials', passIndex: undefined});
    assert.equal(selection.ok, true, selection.error);
    assert.deepEqual(selection.materials.map(({assetPath, keywords}) => ({assetPath, keywords})),
        [{assetPath: featured, keywords: ['PREVIEW_RED']}]);

    const white = [255, 255, 255, 255];
    const green = [0, 255, 0, 255];
    const red = [255, 0, 0, 255];
    assert.match(text(path.join(project, plain)), /^    - _Tint: \{r: 1, g: 1, b: 1, a: 1\}$/m);
    await expectRender({}, white);
    await expectRender(material(plain), green);
    await expectRender(material(tinted), [0, 0, 0, 255]);
    await expectRender(material(featured), red, ['PREVIEW_RED']);
    await expectRender({...material(featured), keywords: []}, green);
    await expectRender(material(featured), red, ['PREVIEW_RED']);

    for (const overrides of [
        {...material(plain), assetPath: other, sourceSha256: before.get(other)},
        {...material(plain), materialSha256: '0'.repeat(64)},
        {...material(plain), materialAssetPath: 'Assets/../Assets/Plain.mat'},
        {...material(plain), materialAssetPath: texture},
        {...material(plain), materialAssetPath: undefined},
        {...material(plain), materialSha256: undefined},
        {...material(plain), operation: 'compile'},
        {...material(plain), operation: 'materials', passIndex: undefined},
    ]) {
        const rejected = await request(overrides);
        assert.equal(rejected.ok, false, JSON.stringify(overrides));
        assert.ok(!rejected.preview?.pngBase64);
        assert.ok(rejected.error, JSON.stringify(overrides));
    }
    if (process.env.ADA_LIVE_MATERIAL_HOST === '1')
        await runLiveHost(project, 'unity-live-material-preview.cjs', extensionRoot);

    if (refreshHost) {
        fs.rmSync(path.join(queue, audit), {force: true});
        await runLiveHost(project, 'unity-live-material-preview-refresh.cjs', extensionRoot);
    }

    for (const [file, original] of before) assert.equal(hash(file), original, file);
    console.log('ADA_CHECK Material preview default white, saved texture green, saved tint black, saved keyword red, explicit empty keywords green. Guards passed and sources unchanged.');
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
