const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {test} = require('node:test');
const {pathToFileURL} = require('node:url');
const {
    createProtocolConnection, StreamMessageReader, StreamMessageWriter
} = require('vscode-languageserver/node');
const {hdrpDeprecatedNotification} = require('../out/hdrpNotice');

test('emits a single HDRP project notice from the running language server', {timeout: 10000}, async t => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'ada-hdrp-lsp-'));
    t.after(() => fs.rm(project, {recursive: true, force: true}));
    const root = await fs.realpath(project);
    const script = 'a'.repeat(32);
    const pipeline = 'b'.repeat(32);
    const write = async (name, text) => {
        const file = path.join(project, name);
        await fs.mkdir(path.dirname(file), {recursive: true});
        await fs.writeFile(file, text);
    };
    await Promise.all([
        write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 7000.0.0b2\n'),
        write('ProjectSettings/GraphicsSettings.asset', 'GraphicsSettings:\n  m_CustomRenderPipeline: {fileID: 11400000, guid: ' + pipeline + ', type: 2}\n'),
        write('Assets/Default.asset.meta', 'guid: ' + pipeline + '\n'),
        write('Assets/Default.asset', 'MonoBehaviour:\n  m_Script: {fileID: 11500000, guid: ' + script + ', type: 3}\n'),
        write('Packages/com.unity.render-pipelines.high-definition/Runtime/RenderPipeline/HDRenderPipelineAsset.cs.meta', 'guid: ' + script + '\n')
    ]);

    const server = spawn(process.execPath, [path.join(__dirname, '../out/server.js'), '--stdio'],
        {stdio: ['pipe', 'pipe', 'inherit']});
    const client = createProtocolConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
    t.after(() => { client.dispose(); server.kill(); });
    client.onRequest('workspace/configuration', ({items}) => items.map(() => ''));
    const notices = [];
    client.onNotification(hdrpDeprecatedNotification, notice => notices.push(notice.projectRoot));
    client.listen();
    await client.sendRequest('initialize', {rootUri: pathToFileURL(project).href, capabilities: {workspace: {configuration: true}}});
    await client.sendNotification('initialized', {});
    for (const name of ['First', 'Second']) {
        await client.sendNotification('textDocument/didOpen', {textDocument: {
            uri: pathToFileURL(path.join(project, 'Assets', name + '.shader')).href,
            languageId: 'shaderlab', version: 1, text: 'Shader "' + name + '" { SubShader {} }'
        }});
    }
    for (let attempt = 0; attempt < 40 && !notices.length; attempt++) await delay(50);
    assert.deepEqual(notices, [root]);
    await client.sendRequest('shutdown');
    await client.sendNotification('exit');
});
