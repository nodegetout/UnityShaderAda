const assert = require('node:assert/strict');
const {inflateSync} = require('node:zlib');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = 'unityShaderAda.openRenderDocCapture';
    const inspect = 'unityShaderAda.inspectRenderDocEvent';
    const load = 'unityShaderAda.loadRenderDocEvents';
    const close = 'unityShaderAda.closeRenderDocCapture';
    const texture = 'unityShaderAda.previewRenderDocTexture';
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
        stages: [{stage: 'Pixel', resourceId: 'Shader/3', name: '', entryPoint: 'frag'}]});
    assert.deepEqual(details.textures.map(texture => [texture.usage, texture.slot, texture.arrayElement]),
        [['read-only', 4, 2], ['color-target', 1, null]]);

    function firstPixel(image) {
        const png = Buffer.from(image.pngBase64, 'base64');
        assert.equal(png.toString('ascii', 37, 41), 'IDAT');
        const scanlines = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
        assert.equal(scanlines[0], 0);
        return [...scanlines.subarray(1, 5)];
    }
    const hasTextureTab = () => vscode.window.tabGroups.all.some(group => group.tabs.some(tab =>
        tab.label === 'RenderDoc Texture' && tab.input instanceof vscode.TabInputWebview));
    async function waitForTextureTab() {
        if (hasTextureTab()) return;
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                listener.dispose();
                reject(new Error('RenderDoc texture tab did not open.'));
            }, 4000);
            const listener = vscode.window.tabGroups.onDidChangeTabs(() => {
                if (!hasTextureTab()) return;
                clearTimeout(timer);
                listener.dispose();
                resolve();
            });
        });
    }
    assert.equal(await vscode.commands.executeCommand(texture, 5, 'Unbound'), undefined);
    const image = await vscode.commands.executeCommand(texture, 5, 'Texture/1');
    await waitForTextureTab();
    assert.deepEqual([image.mip, image.slice, image.width, image.height], [1, 1, 24, 12]);
    assert.deepEqual(firstPixel(image), [255, 0, 0, 255]);
    const full = await vscode.commands.executeCommand(texture, 5, 'Texture/1', {mip: 0, slice: 0});
    assert.deepEqual([full.mip, full.slice, full.width, full.height], [0, 0, 48, 24]);
    assert.deepEqual(firstPixel(full), [0, 0, 255, 255]);
    assert.equal(await vscode.commands.executeCommand(texture, 5, 'Texture/1', {slice: 2}), undefined);

    const page = await vscode.commands.executeCommand(load);
    assert.equal(page.nextOffset, null);
    assert.equal(page.actions.at(-1).eventId, 157);
    assert.equal((await vscode.commands.executeCommand(inspect, 157)).eventId, 157);
    assert.equal(await vscode.commands.executeCommand(load), undefined);
    await vscode.commands.executeCommand(close);
    assert.equal(await vscode.commands.executeCommand(inspect, 157), undefined);
    console.log('ADA_CHECK VS Code opened mock RenderDoc events, inspected bindings, previewed default and explicit texture subresources, and loaded the next page.');
};
