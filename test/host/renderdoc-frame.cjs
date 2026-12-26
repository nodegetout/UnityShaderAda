const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = 'unityShaderAda.openRenderDocCapture';
    const inspect = 'unityShaderAda.inspectRenderDocEvent';
    const load = 'unityShaderAda.loadRenderDocEvents';
    const close = 'unityShaderAda.closeRenderDocCapture';
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.workspace.getConfiguration('unityShaderAda').update('renderDoc.pythonExecutable',
        process.env.ADA_RENDERDOC_PYTHON, vscode.ConfigurationTarget.Global);

    const capture = vscode.Uri.joinPath(root, 'Fixture.rdc');
    const opened = await vscode.commands.executeCommand(open, capture);
    assert.deepEqual(opened, {graphicsApi: 'D3D11', actionCount: 153});
    assert.equal(await vscode.commands.executeCommand(inspect, 157), undefined);

    const details = await vscode.commands.executeCommand(inspect, 5);
    assert.equal(details.eventId, 5);
    assert.deepEqual(details.pipeline, {graphicsApi: 'D3D11', topology: 'TriangleList',
        stages: [{stage: 'Pixel', resourceId: 'Shader/3', entryPoint: 'frag'}]});
    assert.deepEqual(details.textures.map(texture => [texture.usage, texture.slot, texture.arrayElement]),
        [['read-only', 4, 2], ['color-target', 1, null]]);

    const page = await vscode.commands.executeCommand(load);
    assert.equal(page.nextOffset, null);
    assert.equal(page.actions.at(-1).eventId, 157);
    assert.equal((await vscode.commands.executeCommand(inspect, 157)).eventId, 157);
    assert.equal(await vscode.commands.executeCommand(load), undefined);
    await vscode.commands.executeCommand(close);
    assert.equal(await vscode.commands.executeCommand(inspect, 157), undefined);
    console.log('ADA_CHECK VS Code opened mock RenderDoc events, inspected pipeline and texture metadata, and loaded the next page.');
};
