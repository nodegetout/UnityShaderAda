const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);

    const root = vscode.workspace.workspaceFolders[0].uri;
    const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
    const command = (suffix, ...args) => vscode.commands.executeCommand('unityShaderAda.' + suffix, ...args);
    const filter = (query, drawsOnly, shaderQuery) =>
        command('filterRenderDocEvents', {query, drawsOnly, shaderQuery});
    const bound = query => command('filterRenderDocShaders', query);
    const ids = page => page.actions.map(row => row.eventId);
    const stats = page => [page.query, page.drawsOnly, page.shaderQuery, page.total, page.matchCount];

    assert.deepEqual(await command('openRenderDocCapture', capture), {graphicsApi: 'D3D11', actionCount: 153});
    try {
        await filter('AcTiOn', true);
        const opaque = await bound(' oPAquE ');
        assert.deepEqual(stats(opaque), ['AcTiOn', true, 'oPAquE', 3, 2]);
        assert.deepEqual(ids(opaque), [2, 5, 157]);
        assert.equal(opaque.actions[1].parentEventId, 2);
        assert.equal(opaque.nextOffset, null);

        const disabledCompute = await bound('dispatchmain');
        assert.deepEqual(stats(disabledCompute), ['AcTiOn', true, 'dispatchmain', 0, 0]);
        const enabledCompute = await filter('', false, 'disPATCHmain');
        assert.deepEqual(stats(enabledCompute), ['', false, 'disPATCHmain', 1, 1]);
        assert.deepEqual(ids(enabledCompute), [7]);

        const byResource = await bound('sHaDeR/300');
        assert.deepEqual(ids(byResource), [2, 5, 157],
            'Compute dispatches must ignore graphics shader bindings');
        assert.deepEqual(ids(await bound('shader/30')), [], 'Resource ID matching must be exact');
        assert.deepEqual(ids(await bound('VERTOVERLAY')), [157]);
        assert.deepEqual(ids(await bound('meshmain')), [8]);

        const [stale, latest] = await Promise.all([bound('Opaque'), bound('Counter')]);
        if (stale !== undefined) assert.equal(stale.shaderQuery, 'Opaque');
        assert.deepEqual(stats(latest), ['', false, 'Counter', 1, 1]);
        assert.deepEqual(ids(latest), [7]);
        assert.equal(await command('loadRenderDocEvents'), undefined);

        assert.equal(await command('clearRenderDocEventFilter'), true);
        const normalLast = await command('loadRenderDocEvents');
        assert.equal(normalLast.total, 153);
        assert.equal(normalLast.actions.at(-1).eventId, 157);
    } finally {
        await command('closeRenderDocCapture');
    }
    console.log('ADA_CHECK RenderDoc shader resource names, entry points, exact IDs, ancestry, stage filters and replacement queries');
};
