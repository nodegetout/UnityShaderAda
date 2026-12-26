const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);

    const root = vscode.workspace.workspaceFolders[0].uri;
    const command = (id, ...args) => vscode.commands.executeCommand('unityShaderAda.' + id, ...args);
    const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
    assert.deepEqual(await command('openRenderDocCapture', capture), {graphicsApi: 'D3D11', actionCount: 153});
    assert.equal(await command('viewRenderDocVertices', 5), undefined);
    const details = await command('inspectRenderDocEvent', 5);
    assert.ok(details.pipeline.stages.some(stage => stage.stage === 'Vertex'));

    const tabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab =>
        tab.label === 'RenderDoc Vertex Output' && tab.input instanceof vscode.TabInputWebview);
    async function waitForTabs(count) {
        if (tabs().length === count) return;
        await new Promise((resolve, reject) => {
            const listener = vscode.window.tabGroups.onDidChangeTabs(() => {
                if (tabs().length !== count) return;
                clearTimeout(timer);
                listener.dispose();
                resolve();
            });
            const timer = setTimeout(() => {
                listener.dispose();
                reject(new Error('Expected ' + count + ' RenderDoc Vertex Output tabs. Found ' + tabs().length + '.'));
            }, 5000);
        });
    }

    const first = await command('viewRenderDocVertices', 5);
    await waitForTabs(1);
    assert.deepEqual([first.eventId, first.stage, first.indexed, first.instance, first.view,
        first.offset, first.rows.length, first.total, first.nextOffset],
    [5, 'vs-out', false, 0, 0, 0, 96, 105, 96]);
    assert.deepEqual(first.rows[0], {element: 0, vertex: 0, index: null, position: [0, 0, 0, 1]});
    assert.deepEqual(first.rows.at(-1).position, [95, 0, 0, 1]);

    const next = await command('viewRenderDocVertices', 5, {instance: 1, view: 1, offset: first.nextOffset});
    await waitForTabs(1);
    assert.deepEqual([next.instance, next.view, next.offset, next.total, next.nextOffset, next.rows.length],
        [1, 1, 96, 105, null, 9]);
    assert.deepEqual(next.rows[0], {element: 96, vertex: 96, index: null, position: [96, 1, 1, 1]});
    assert.deepEqual(next.rows.at(-1).position, [104, 1, 1, 1]);

    assert.equal(await vscode.window.tabGroups.close(tabs()[0]), true);
    await waitForTabs(0);
    const reopened = await command('viewRenderDocVertices', 5, {offset: 96});
    assert.deepEqual(reopened.rows[0].position, [96, 0, 0, 1]);
    await waitForTabs(1);
    await command('closeRenderDocCapture');
    await waitForTabs(0);
    console.log('ADA_CHECK RenderDoc VSOut first and second pages, instance/view coordinates, and tab close/reopen passed.');
};
