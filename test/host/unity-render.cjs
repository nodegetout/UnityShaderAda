const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const shader = vscode.Uri.joinPath(root, 'Assets', 'Preview.shader');
    const broken = vscode.Uri.joinPath(root, 'Assets', 'Broken.shader');
    const original = readFileSync(shader.fsPath, 'utf8');
    const editor = await vscode.window.showTextDocument(shader);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const render = 'unityShaderAda.previewShaderPass';
    const allTabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs);
    const tabs = () => allTabs().filter(tab => tab.label === 'Unity Shader Preview');
    async function waitForPreviewTab() {
        if (tabs().length) return;
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                listener.dispose();
                reject(new Error('Preview tab did not open. Tabs: ' + allTabs().map(tab => tab.label).join(', ')));
            }, 4000);
            const listener = vscode.window.tabGroups.onDidChangeTabs(() => {
                if (!tabs().length) return;
                clearTimeout(timer);
                listener.dispose();
                resolve();
            });
        });
    }
    const position = editor.document.positionAt(original.indexOf('#pragma multi_compile_local'));
    editor.selection = new vscode.Selection(position, position);

    const blue = await vscode.commands.executeCommand(render, {uri:shader, passIndex:0});
    assert.ok(blue?.preview, JSON.stringify(blue));
    assert.deepEqual(centerPixel(blue.preview), [0,0,255,255]);
    await waitForPreviewTab();
    assert.equal(tabs().length, 1);
    assert.ok(tabs()[0].input instanceof vscode.TabInputWebview);
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, shader.fsPath);

    const groupId = JSON.stringify(['multi_compile_local', ['PREVIEW_RED'], true]);
    assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword:'PREVIEW_RED'}), true);
    const red = await vscode.commands.executeCommand(render, {uri:shader, passIndex:0});
    assert.deepEqual(red?.keywords, ['PREVIEW_RED']);
    assert.deepEqual(centerPixel(red.preview), [255,0,0,255]);
    assert.equal(tabs().length, 1);

    const failed = await vscode.commands.executeCommand(render, {uri:broken, passIndex:0});
    assert.equal(failed?.ok, false, JSON.stringify(failed));
    assert.equal(failed?.preview, undefined);
    assert.ok(vscode.languages.getDiagnostics(broken).some(issue => /PREVIEW_MISSING_FIXTURE/.test(issue.message)));

    assert.equal(await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '// Unsaved\n')), true);
    assert.equal(await vscode.commands.executeCommand(render, {uri:shader, passIndex:0}), undefined);
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    assert.equal(readFileSync(shader.fsPath, 'utf8'), original);
    console.log('ADA_CHECK VS Code opened one preview panel and rendered blue and red pixels from Unity, surfaced compiler errors, and refused unsaved source.');
};
