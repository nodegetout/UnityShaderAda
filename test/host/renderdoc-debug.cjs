const assert = require('node:assert/strict');
const {setTimeout: wait} = require('node:timers/promises');
const vscode = require('vscode');

const debugType = 'unityShaderAda.renderDocShader';

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);
    const sessions = [];
    const tracker = vscode.debug.registerDebugAdapterTrackerFactory(debugType, {
        createDebugAdapterTracker(session) {
            const events = [];
            const responses = [];
            sessions.push({session, events, responses});
            return {onDidSendMessage(message) {
                if (message.type === 'event') events.push(message);
                if (message.type === 'response') responses.push(message);
            }};
        }
    });
    const command = (suffix, ...args) => vscode.commands.executeCommand('unityShaderAda.' + suffix, ...args);
    async function awaited(find, message) {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
            const item = find();
            if (item) return item;
            await wait(30);
        }
        assert.fail(message);
    }
    const waitEvent = (trace, event, after = 0) => awaited(
        () => trace.events.slice(after).find(item => item.event === event),
        'Expected DAP ' + event + ' event. Got: ' + trace.events.map(item => item.event).join(', '));
    async function stack(session, threadId, line) {
        const response = await session.customRequest('stackTrace', {threadId});
        const top = response.stackFrames[0];
        assert.equal(top.line, line);
        assert.equal(top.name, 'fixtureEntry');
        assert.match(top.source.path, /^unityshaderada-captured:/);
        return top;
    }
    async function inspectTrace(method, coordinates, input) {
        const previous = sessions.length;
        assert.equal(await command(method, 5, ...coordinates), true);
        const trace = await awaited(() => sessions[previous], 'No RenderDoc Shader debug session started');
        const {session} = trace;
        const initial = await waitEvent(trace, 'stopped');
        assert.equal(initial.body.reason, 'entry');
        const threadId = initial.body.threadId;
        const threads = await session.customRequest('threads');
        assert.ok(threads.threads.some(thread => thread.id === threadId));
        const top = await stack(session, threadId, 1);
        const source = await session.customRequest('source', {source: top.source});
        assert.match(source.content, /float fixtureEntry\(\)/);
        const sourceUri = vscode.Uri.parse(top.source.path);
        const document = await vscode.workspace.openTextDocument(sourceUri);
        assert.match(document.lineAt(0).text, /float fixtureEntry\(\)/);
        await awaited(() => vscode.window.visibleTextEditors.some(editor => editor.document === document),
            'VS Code did not show the captured shader at the debug stop.');

        async function variable(name) {
            const {scopes} = await session.customRequest('scopes', {frameId: top.id});
            assert.ok(scopes.length >= 2);
            for (const scope of scopes) {
                const {variables} = await session.customRequest('variables', {variablesReference: scope.variablesReference});
                const match = variables.find(entry => entry.name === name);
                if (match) return match;
            }
            assert.fail('Missing shader debug variable ' + name);
        }
        assert.match((await variable(input)).value, /12\.5/);
        assert.equal((await variable('counter (after)')).value, '0');

        let after = trace.events.length;
        await session.customRequest('next', {threadId});
        assert.equal((await waitEvent(trace, 'stopped', after)).body.reason, 'step');
        await stack(session, threadId, 2);
        assert.equal((await variable('counter (after)')).value, '1');

        const unavailable = await session.customRequest('setBreakpoints', {
            source: top.source, breakpoints: [{line: 3}]
        });
        assert.equal(unavailable.breakpoints[0].verified, false);
        const point = new vscode.SourceBreakpoint(new vscode.Location(sourceUri, new vscode.Position(3, 0)));
        const responseStart = trace.responses.length;
        vscode.debug.addBreakpoints([point]);
        try {
            await awaited(() => trace.responses.slice(responseStart).some(reply => reply.command === 'setBreakpoints' &&
                reply.body?.breakpoints?.some(bp => bp.verified && bp.line === 4)), 'The captured editor breakpoint was not registered.');
            after = trace.events.length;
            await session.customRequest('continue', {threadId});
            assert.equal((await waitEvent(trace, 'stopped', after)).body.reason, 'breakpoint');
            await stack(session, threadId, 4);
            assert.equal((await variable('counter (after)')).value, '2');
        } finally {
            vscode.debug.removeBreakpoints([point]);
        }

        after = trace.events.length;
        await session.customRequest('continue', {threadId});
        await waitEvent(trace, 'terminated', after);
    }

    try {
        const root = vscode.workspace.workspaceFolders[0].uri;
        const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
        assert.deepEqual(await command('openRenderDocCapture', capture), {graphicsApi: 'D3D11', actionCount: 153});
        assert.equal((await command('inspectRenderDocEvent', 5)).eventId, 5);
        assert.equal(await command('debugRenderDocVertex', 5, 7), false);
        assert.equal(await command('debugRenderDocPixel', 5, 4, 5), false);
        const vertices = await command('viewRenderDocVertices', 5, {instance: 1, view: 1});
        assert.equal(vertices.rows.length, 96);
        assert.equal(await command('debugRenderDocVertex', 5, 104), false);
        assert.equal(await command('debugRenderDocVertex', 157, 7), false);
        await inspectTrace('debugRenderDocVertex', [7], 'vertexInput');

        const texture = await command('previewRenderDocTexture', 5, 'Texture/1');
        assert.deepEqual([texture.mip, texture.slice, texture.width, texture.height], [1, 1, 24, 12]);
        assert.equal(await command('debugRenderDocPixel', 5, 24, 5), false);
        assert.equal(await command('debugRenderDocPixel', 157, 4, 5), false);
        await inspectTrace('debugRenderDocPixel', [4, 5], 'pixelInput');

        await command('closeRenderDocCapture');
        assert.equal(await command('debugRenderDocVertex', 5, 7), false);
        assert.equal(await command('debugRenderDocPixel', 5, 4, 5), false);
        assert.equal(sessions.length, 2, 'Invalid and stale selections must not open debug sessions.');
    } finally {
        const session = vscode.debug.activeDebugSession;
        if (session?.type === debugType) await vscode.debug.stopDebugging(session).catch(() => undefined);
        tracker.dispose();
        await command('closeRenderDocCapture');
    }
    console.log('ADA_CHECK RenderDoc vertex and pixel DAP traces opened, stepped, inspected variables and stopped at captured breakpoints.');
};
