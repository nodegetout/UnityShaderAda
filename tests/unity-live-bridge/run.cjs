const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

const [editor, version = '6000.7.1f1'] = process.argv.slice(2);
if (!editor || !existsSync(editor) || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version))
    throw new Error('Usage: node tests/unity-live-bridge/run.cjs /path/to/Unity VERSION');

const root = path.resolve(__dirname, '../..');
const extensionRoot = process.env.ADA_EXTENSION_ROOT || root;
const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'unity-live-bridge-')));
const asset = 'Assets/Good.shader';
const brokenAsset = 'Assets/Broken.shader';
const template = (name, color) => `Shader "Hidden/UnityShaderAda/${name}" {
SubShader {
    Pass {
        Name "SMOKE"
        HLSLPROGRAM
        #pragma vertex Vert
        #pragma fragment Frag
        #pragma multi_compile _ LIVE_RED
        float4 Vert(float4 pos : POSITION) : SV_POSITION { return pos; }
        float4 Frag() : SV_Target {
            #if defined(LIVE_RED)
            return float4(1, 0, 0, 1);
            #else
            return ${color};
            #endif
        }
        ENDHLSL
    }
}
}
`;
const write = (relative, text) => {
    const file = path.join(project, relative);
    mkdirSync(path.dirname(file), {recursive:true});
    writeFileSync(file, text);
};
const sha = file => createHash('sha256').update(readFileSync(path.join(project, file))).digest('hex');

write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version + '\n');
write('Packages/manifest.json', '{"dependencies":{}}\n');
write(asset, template('LiveGood', 'float4(0.2, 0.5, 1, 1)'));
write(brokenAsset, template('LiveBroken', 'UNDEFINED_LIVE_FIXTURE'));
write('Outside.shader', template('Outside', 'float4(1,1,1,1)'));
symlinkSync(path.join(project, 'Outside.shader'), path.join(project, 'Assets', 'Symlink.shader'));
cpSync(path.join(extensionRoot, 'unity', 'com.nodegetout.unityshaderada'),
    path.join(project, 'Packages', 'com.nodegetout.unityshaderada'), {recursive:true});

const original = sha(asset);
const broken = sha(brokenAsset);
const log = path.join(project, 'Editor.log');
const queue = path.join(project, 'Temp', 'UnityShaderAda', 'v1');
const status = path.join(queue, 'status.json');
console.log('Project:', project);
console.log('Log:', log);
const instance = spawn(editor, ['-batchmode', '-projectPath', project, '-logFile', log], {stdio:'ignore'});
let stopped = false;
let startError;
instance.on('exit', () => {stopped = true;});
instance.on('error', error => {startError = error;});

async function awaitJson(file, timeout) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
        if (startError) throw startError;
        if (stopped) throw new Error('Unity exited before producing ' + file);
        if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
        await delay(100);
    }
    throw new Error('Timed out waiting for ' + file);
}

async function runHost() {
    const code = process.env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const temp = mkdtempSync(path.join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ada-live-'));
    console.log('VS Code profile:', temp);
    const env = {...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await new Promise((resolve, reject) => {
        const child = spawn(code, [
            '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
            '--disable-updates', '--disable-extensions', '--disable-workspace-trust',
            '--extensionDevelopmentPath=' + extensionRoot,
            '--extensionTestsPath=' + path.join(root, 'test', 'host', 'unity-live.cjs'), project
        ], {env, stdio:'inherit', timeout:120000});
        child.once('error', reject);
        child.once('close', resolve);
    });
    assert.equal(result, 0, 'The isolated VS Code host test failed');
}

async function main() {
    const heartbeat = await awaitJson(status, 90000);
    assert.equal(heartbeat.protocol, 1);
    assert.match(heartbeat.session, /^[a-f0-9]{32}$/);
    assert.ok(Math.abs(Date.now() - heartbeat.time) < 5000);
    const request = async (value) => {
        const id = randomUUID().replaceAll('-', '');
        const envelope = {protocol: 1, id, session: heartbeat.session, ...value};
        const destination = path.join(queue, 'requests', id + '.json');
        writeFileSync(destination + '.tmp', JSON.stringify(envelope));
        renameSync(destination + '.tmp', destination);
        const result = await awaitJson(path.join(queue, 'responses', id + '.json'), 30000);
        assert.equal(result.id, id);
        assert.equal(result.protocol, 1);
        assert.equal(result.session, heartbeat.session);
        return result;
    };

    const inspect = await request({operation:'inspect', assetPath:asset});
    assert.ok(inspect.ok, inspect.error);
    assert.equal(inspect.sourceSha256, original);
    assert.deepEqual(inspect.passes, [{index: 0, name:'SMOKE'}]);

    const compile = await request({operation:'compile', assetPath:asset, sourceSha256:original, passIndex:0, keywords:['LIVE_RED']});
    assert.ok(compile.ok, compile.error);
    assert.equal(compile.compiled, true);
    assert.deepEqual(compile.keywords, ['LIVE_RED']);
    assert.deepEqual(compile.diagnostics, []);

    const unknownKeyword = await request({operation:'compile', assetPath:asset, sourceSha256:original, passIndex:0,
        keywords:['UNKNOWN_SHADER_KEYWORD']});
    assert.equal(unknownKeyword.ok, false);
    assert.match(unknownKeyword.error, /does not declare keyword/);

    const failed = await request({operation:'compile', assetPath:brokenAsset, sourceSha256:broken, passIndex:0});
    assert.equal(failed.ok, false);
    assert.equal(failed.compiled, false);
    assert.ok(failed.diagnostics.some(issue => issue.severity === 'error' &&
        issue.file.includes('Broken.shader') && /UNDEFINED_LIVE_FIXTURE/.test(issue.message)));

    const stale = await request({operation:'compile', assetPath:asset, sourceSha256:'0'.repeat(64)});
    assert.equal(stale.ok, false);
    assert.match(stale.error, /changed/);
    const missing = await request({operation:'compile', assetPath:asset, sourceSha256:original, passIndex:7});
    assert.equal(missing.ok, false);
    assert.match(missing.error, /unavailable/);
    for (const escape of ['Assets/../Outside.shader', 'Assets/Symlink.shader']) {
        const rejected = await request({operation:'inspect', assetPath:escape});
        assert.equal(rejected.ok, false, escape);
    }
    if (process.env.ADA_LIVE_HOST === '1') await runHost();
    assert.equal(sha(asset), original);
    assert.equal(sha(brokenAsset), broken);
    console.log('ADA_CHECK Unity bridge inspected and compiled the selected variant, returned Shader errors, rejected stale hash, unavailable pass and path escapes; source unchanged');
}

main().catch(error => {
    console.error(error);
    if (existsSync(log)) console.error(readFileSync(log, 'utf8').split('\n').slice(-60).join('\n'));
    process.exitCode = 1;
}).finally(async () => {
    if (stopped) return;
    instance.kill('SIGTERM');
    for (let retry = 0; retry < 50 && !stopped; retry++) await delay(100);
    if (!stopped) instance.kill('SIGKILL');
});
