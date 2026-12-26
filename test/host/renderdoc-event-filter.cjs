const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);
    const root = vscode.workspace.workspaceFolders[0].uri;
    const command = (suffix, ...args) => vscode.commands.executeCommand('unityShaderAda.' + suffix, ...args);
    const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
    const filter = (query, drawsOnly = false) => command('filterRenderDocEvents', {query, drawsOnly});
    const load = () => command('loadRenderDocEvents');
    const inspect = eventId => command('inspectRenderDocEvent', eventId);
    const ids = page => page.actions.map(row => row.eventId);
    const summary = page => [page.query, page.drawsOnly, page.total, page.matchCount];

    assert.deepEqual(await command('openRenderDocCapture', capture), {graphicsApi: 'D3D11', actionCount: 153});
    try {
        assert.equal(await inspect(157), undefined, 'late event should require another page or a filter');
        const late = await filter('157');
        assert.deepEqual(summary(late), ['157', false, 1, 1]);
        assert.deepEqual(ids(late), [157]);
        assert.equal(late.nextOffset, null);
        assert.equal((await inspect(157)).eventId, 157);

        const child = await filter('5', true);
        assert.deepEqual(summary(child), ['5', true, 2, 1]);
        assert.deepEqual(ids(child), [2, 5]);
        assert.deepEqual(child.actions.map(item => [item.parentEventId, item.depth]), [[null, 0], [2, 1]]);
        assert.equal((await inspect(5)).eventId, 5);

        const folded = await filter(' aCtIoN ');
        assert.deepEqual(summary(folded), ['aCtIoN', false, 153, 153]);
        assert.equal(folded.actions[0].name, 'Action 2');
        assert.ok(folded.nextOffset > 0);
        const last = await load();
        assert.deepEqual(summary(last), ['aCtIoN', false, 153, 153]);
        assert.equal(last.nextOffset, null);
        const all = [...ids(folded), ...ids(last)];
        assert.deepEqual(all, [2, 5, ...Array.from({length: 151}, (_, i) => i + 7)]);
        assert.equal(await load(), undefined);

        const draws = await filter('', true);
        assert.deepEqual(summary(draws), ['', true, 152, 151]);
        assert.deepEqual(ids(draws).slice(0, 3), [2, 5, 8]);
        assert.ok(!ids(draws).includes(7));

        const missing = await filter('no matching event');
        assert.deepEqual(summary(missing), ['no matching event', false, 0, 0]);
        assert.deepEqual(ids(missing), []);
        assert.equal(missing.nextOffset, null);
        assert.equal(await load(), undefined);

        assert.equal(await filter(''), undefined);
        assert.equal((await inspect(7)).eventId, 7);
        assert.deepEqual(ids(await filter('157')), [157]);
        assert.equal(await command('clearRenderDocEventFilter'), true);
        assert.equal(await inspect(157), undefined);
        assert.equal((await inspect(7)).eventId, 7);
        const normalLast = await load();
        assert.equal(normalLast.total, 153);
        assert.equal(normalLast.actions.at(-1).eventId, 157);
    } finally {
        await command('closeRenderDocCapture');
    }
    console.log('ADA_CHECK RenderDoc event ID, ancestry, case-insensitive search, filtered paging, draw flags and clear');
};
