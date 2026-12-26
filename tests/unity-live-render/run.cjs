const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {centerPixel} = require('./pixels.cjs');
const {runLiveHost} = require('../unity-live-host.cjs');

const [editor, version = '6000.7.1f1'] = process.argv.slice(2);
if (!editor || !fs.existsSync(editor) || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version))
    throw new Error('Usage: node tests/unity-live-render/run.cjs /path/to/Unity VERSION');

const extensionRoot = process.env.ADA_EXTENSION_ROOT || path.resolve(__dirname, '../..');
const project = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-live-render-')));
const asset = 'Assets/Preview.shader';
const broken = 'Assets/Broken.shader';
const log = path.join(project, 'Editor.log');
const queue = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
const autoRefresh = process.env.ADA_AUTO_PREVIEW_HOST === '1';
const write = (relative, content) => {
    const destination = path.join(project, relative);
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.writeFileSync(destination, content);
};
const hash = relative => createHash('sha256').update(fs.readFileSync(path.join(project, relative))).digest('hex');
fs.cpSync(path.join(__dirname, 'Assets'), path.join(project, 'Assets'), {recursive:true});
if (process.env.ADA_RENDER_FIXTURE) fs.copyFileSync(process.env.ADA_RENDER_FIXTURE, path.join(project, asset));
write(broken, fs.readFileSync(path.join(project, asset), 'utf8')
    .replace('/LiveRenderSmoke', '/LiveRenderBroken').replace('return float4(0, 0, 1, 1);', 'return PREVIEW_MISSING_FIXTURE;'));
write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version + '\n');
write('Packages/manifest.json', '{"dependencies":{}}\n');
fs.cpSync(path.join(extensionRoot, 'unity', 'com.nodegetout.unityshaderada'),
    path.join(project, 'Packages', 'com.nodegetout.unityshaderada'), {recursive:true});
if (autoRefresh) {
    const shader = fs.readFileSync(path.join(project, asset), 'utf8');
    write(asset, shader.replace('#include "UnityCG.cginc"', '#include "UnityCG.cginc"\n            #include "PreviewColor.hlsl"')
        .replace('return float4(0, 0, 1, 1);', 'return SavedPreviewColor();'));
    write('Assets/PreviewColor.hlsl', 'float4 SavedPreviewColor() { return float4(0, 0, 1, 1); }\n');
    write('Assets/Unrelated.shader', shader.replace('/LiveRenderSmoke', '/LiveRenderUnrelated'));

    // Mirror the exact published Unity response inside this disposable test project.
    const bridge = 'Packages/com.nodegetout.unityshaderada/Editor/ShaderLiveBridge.cs';
    const implementation = fs.readFileSync(path.join(project, bridge), 'utf8');
    const publish = 'Publish(Path.Combine(Responses, id + ".json"), response);';
    assert.ok(implementation.includes(publish));
    write(bridge, implementation.replace(publish,
        'if (request.operation == "render" && response.ok) Publish(Path.Combine(Queue, "auto-refresh-audit.json"), response);\n            ' + publish));
}

console.log('Project:', project);
console.log('Log:', log);
const unity = spawn(editor, ['-batchmode', '-projectPath', project, '-logFile', log], {stdio:'ignore'});
let stopped = false;
let spawnError;
unity.on('exit', () => { stopped = true; });
unity.on('error', error => { spawnError = error; });

async function waitJson(file, timeout = 30000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        if (spawnError) throw spawnError;
        if (stopped) throw new Error('Unity exited while waiting for ' + file);
        if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
        await delay(100);
    }
    throw new Error('Timed out waiting for ' + file);
}

async function main() {
    const source = hash(asset);
    const badSource = hash(broken);
    const heartbeat = await waitJson(path.join(queue, 'status.json'), 90000);
    const request = async (overrides) => {
        const id = randomUUID().replaceAll('-', '');
        const file = path.join(queue, 'requests', id + '.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify({
            protocol:1, id, session:heartbeat.session, operation:'render', assetPath:asset,
            sourceSha256:source, passIndex:0, ...overrides
        }));
        fs.renameSync(file + '.tmp', file);
        const response = await waitJson(path.join(queue, 'responses', id + '.json'));
        assert.equal(response.id, id);
        assert.equal(response.session, heartbeat.session);
        return response;
    };

    const blue = await request({});
    assert.equal(blue.ok, true, blue.error);
    assert.equal(blue.compiled, true);
    assert.deepEqual(centerPixel(blue.preview), [0,0,255,255]);
    const red = await request({keywords:['PREVIEW_RED']});
    assert.equal(red.ok, true, red.error);
    assert.deepEqual(red.keywords, ['PREVIEW_RED']);
    assert.deepEqual(centerPixel(red.preview), [255,0,0,255]);

    const bad = await request({assetPath:broken, sourceSha256:badSource});
    assert.equal(bad.ok, false);
    assert.ok(!bad.preview?.pngBase64);
    assert.ok(bad.diagnostics.some(issue => /PREVIEW_MISSING_FIXTURE/.test(issue.message)));
    for (const [options, error] of [
        [{passIndex:7}, /unavailable/],
        [{passIndex:undefined}, /invalid/i],
        [{sourceSha256:undefined}, /invalid/i],
        [{sourceSha256:'0'.repeat(64)}, /changed/],
    ]) {
        const rejected = await request(options);
        assert.equal(rejected.ok, false);
        assert.ok(!rejected.preview?.pngBase64);
        assert.match(rejected.error, error);
    }
    if (process.env.ADA_LIVE_HOST === '1') await runLiveHost(project, 'unity-render.cjs', extensionRoot);
    assert.equal(hash(asset), source);
    assert.equal(hash(broken), badSource);
    console.log('ADA_CHECK Unity render preview 128x128: blue RGBA(0,0,255,255), local-keyword red RGBA(255,0,0,255); error/Pass/hash guards passed, source unchanged');
    if (autoRefresh) await runLiveHost(project, 'unity-render-auto-refresh.cjs', extensionRoot);
}

main().catch(error => {
    console.error(error);
    if (fs.existsSync(log)) console.error(fs.readFileSync(log, 'utf8').split('\n').slice(-45).join('\n'));
    process.exitCode = 1;
}).finally(async () => {
    if (stopped) return;
    unity.kill('SIGTERM');
    for (let retry = 0; retry < 50 && !stopped; retry++) await delay(100);
    if (!stopped) unity.kill('SIGKILL');
});
