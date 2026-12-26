const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);

    const root = vscode.workspace.workspaceFolders[0].uri;
    const command = (id, ...args) => vscode.commands.executeCommand('unityShaderAda.' + id, ...args);
    const sample = (...args) => command('sampleRenderDocPixel', ...args);
    const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
    assert.deepEqual(await command('openRenderDocCapture', capture), {graphicsApi: 'D3D11', actionCount: 153});
    assert.equal(await sample(5, 0, 0), undefined);
    assert.equal((await command('inspectRenderDocEvent', 5)).eventId, 5);
    assert.equal(await sample(5, 0, 0), undefined);

    const preview = await command('previewRenderDocTexture', 5, 'Texture/1');
    assert.deepEqual([preview.width, preview.height, preview.mip, preview.slice], [24, 12, 1, 1]);
    assert.equal(await sample(7, 0, 0), undefined);
    assert.equal(await sample(5, -1, 0), undefined);
    assert.equal(await sample(5, 1.5, 0), undefined);
    assert.equal(await sample(5, 24, 0), undefined);
    assert.equal(await sample(5, 0, 12), undefined);
    assert.equal(await sample(5, 0, 0, 1), undefined);

    const first = await sample(5, 23, 11);
    assert.ok(first);
    assert.deepEqual([first.eventId, first.resourceId, first.mip, first.slice, first.x, first.y, first.sample],
        [5, 'Texture/1', 1, 1, 23, 11, 0]);
    assert.deepEqual([first.width, first.height, first.format, first.kind, first.sampleCount, first.values],
        [24, 12, 'R32G32B32A32_FLOAT', 'float', 1, [-0.5, 23.125, 11.25, 1.5]]);

    const next = await command('previewRenderDocTexture', 5, 'Texture/1', {mip: 0, slice: 0});
    assert.deepEqual([next.width, next.height, next.mip, next.slice], [48, 24, 0, 0]);
    const second = await sample(5, 25, 13, 0);
    assert.ok(second);
    assert.deepEqual([second.eventId, second.resourceId, second.mip, second.slice, second.x, second.y, second.sample],
        [5, 'Texture/1', 0, 0, 25, 13, 0]);
    assert.deepEqual([second.width, second.height, second.sampleCount, second.values],
        [48, 24, 1, [-0.5, 25.125, 13.25, 0.5]]);

    assert.equal((await command('inspectRenderDocEvent', 7)).eventId, 7);
    assert.equal(await sample(5, 0, 0), undefined);
    assert.equal(await sample(7, 0, 0), undefined);
    await command('closeRenderDocCapture');
    assert.equal(await sample(7, 0, 0), undefined);
    console.log('ADA_CHECK RenderDoc sampled native float values and rejected stale or invalid texture selections.');
};
