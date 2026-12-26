const assert = require('node:assert/strict');
const {realpathSync} = require('node:fs');
const {setTimeout: wait} = require('node:timers/promises');
const vscode = require('vscode');

const debugType = 'unityShaderAda.renderDocShader';
const capturedScheme = 'unityshaderada-captured';

async function poll(read, message) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
        const result = read();
        if (result) return result;
        await wait(30);
    }
    assert.fail(message);
}

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);
    const command = (suffix, ...args) => vscode.commands.executeCommand('unityShaderAda.' + suffix, ...args);
    const root = vscode.workspace.workspaceFolders[0].uri;
    const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
    const uri = vscode.Uri.file(realpathSync(vscode.Uri.joinPath(root, 'Assets', 'ShaderTrace.hlsl').fsPath));
    const local = await vscode.workspace.openTextDocument(uri);
    const sessions = [];
    const tracker = vscode.debug.registerDebugAdapterTrackerFactory(debugType, {
        createDebugAdapterTracker(session) {
            const messages = [];
            sessions.push({session, messages});
            return {onDidSendMessage(message) { messages.push(message); }};
        }
    });

    const event = (trace, name, after = 0) => poll(() => trace.messages.slice(after)
        .find(item => item.type === 'event' && item.event === name), 'Missing DAP event ' + name);

    async function start(method, ...args) {
        const index = sessions.length;
        assert.equal(await command(method, 5, ...args), true);
        const trace = await poll(() => sessions[index], 'Missing RenderDoc debug session');
        const stopped = await event(trace, 'stopped');
        assert.equal(stopped.body.reason, 'entry');
        return {trace, threadId: stopped.body.threadId};
    }

    const stack = async (trace, threadId) =>
        (await trace.session.customRequest('stackTrace', {threadId})).stackFrames[0];

    async function finish(trace, threadId) {
        const after = trace.messages.length;
        await trace.session.customRequest('continue', {threadId});
        await event(trace, 'terminated', after);
        await poll(() => vscode.debug.activeDebugSession?.id !== trace.session.id,
            'VS Code did not leave the old debug session');
    }

    try {
        assert.deepEqual(await command('openRenderDocCapture', capture), {graphicsApi: 'D3D11', actionCount: 153});
        assert.equal((await command('inspectRenderDocEvent', 5)).eventId, 5);
        assert.ok(await command('viewRenderDocVertices', 5, {instance: 1, view: 1}));

        const first = await start('debugRenderDocVertex', 7);
        const {trace, threadId} = first;
        const top = await stack(trace, threadId);
        assert.equal(top.line, 1);
        assert.equal(top.source.path, uri.fsPath);
        await poll(() => vscode.window.visibleTextEditors.some(editor => editor.document.uri.toString() === uri.toString()),
            'VS Code did not display the local shader source');

        const point = new vscode.SourceBreakpoint(new vscode.Location(uri, new vscode.Position(3, 0)));
        const afterBreakpoint = trace.messages.length;
        vscode.debug.addBreakpoints([point]);
        try {
            await poll(() => trace.messages.slice(afterBreakpoint).some(message =>
                message.type === 'response' && message.command === 'setBreakpoints' &&
                message.body?.breakpoints?.some(bp => bp.verified && bp.line === 4)),
            'The local shader breakpoint was not verified.');
            const afterContinue = trace.messages.length;
            await trace.session.customRequest('continue', {threadId});
            assert.equal((await event(trace, 'stopped', afterContinue)).body.reason, 'breakpoint');
            const stopped = await stack(trace, threadId);
            assert.equal(stopped.source.path, uri.fsPath);
            assert.equal(stopped.line, 4);
            const change = new vscode.WorkspaceEdit();
            change.replace(uri, local.lineAt(3).range, '  counter += 2; // local source changed after capture');
            const afterEdit = trace.messages.length;
            assert.ok(await vscode.workspace.applyEdit(change));
            await event(trace, 'loadedSource', afterEdit);
            assert.equal(vscode.Uri.parse((await stack(trace, threadId)).source.path).scheme, capturedScheme);
            assert.ok(await local.save());
        } finally {
            vscode.debug.removeBreakpoints([point]);
        }
        await finish(trace, threadId);

        assert.ok(await command('previewRenderDocTexture', 5, 'Texture/1'));
        const second = await start('debugRenderDocPixel', 4, 5);
        const fallback = await stack(second.trace, second.threadId);
        const capturedUri = vscode.Uri.parse(fallback.source.path);
        assert.equal(capturedUri.scheme, capturedScheme);
        assert.notEqual(vscode.workspace.fs.isWritableFileSystem(capturedScheme), true);
        const captured = await vscode.workspace.openTextDocument(capturedUri);
        assert.match(captured.getText(), /float fixtureEntry\(\)/);
        assert.doesNotMatch(captured.getText(), /local source changed/);
        await finish(second.trace, second.threadId);
        assert.equal(sessions.length, 2);
    } finally {
        tracker.dispose();
        const session = vscode.debug.activeDebugSession;
        if (session?.type === debugType) await vscode.debug.stopDebugging(session).catch(() => undefined);
        await command('closeRenderDocCapture');
    }
    console.log('ADA_CHECK RenderDoc local shader path, verified local breakpoint and read-only captured source fallback');
};
