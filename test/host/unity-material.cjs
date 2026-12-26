const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'Selected.shader');
    const editor = await vscode.window.showTextDocument(uri);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const original = readFileSync(uri.fsPath, 'utf8');
    const material = 'unityShaderAda.selectUnityMaterialVariant';
    const position = editor.document.positionAt(original.lastIndexOf('MaterialTint()') + 1);
    editor.selection = new vscode.Selection(position, position);

    const definition = async () => {
        const [location] = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, position);
        assert.equal(location?.uri.fsPath, uri.fsPath);
        return editor.document.lineAt(location.range.start.line).text;
    };
    assert.deepEqual(await vscode.commands.executeCommand(material, {assetPath:'Assets/Direct asset.mat'}), {
        name: 'Direct asset', assetPath: 'Assets/Direct asset.mat', keywords: ['SELECTED_RED']
    });
    assert.match(await definition(), /float4\(1, 0, 0, 1\)/);
    assert.deepEqual(await vscode.commands.executeCommand(material, {assetPath:''}), {
        name: 'Scene shared material', assetPath: '', keywords: ['SELECTED_BLUE']
    });
    assert.match(await definition(), /float4\(0, 0, 1, 1\)/);
    assert.equal(editor.document.isDirty, false);
    assert.equal(readFileSync(uri.fsPath, 'utf8'), original);
    console.log('ADA_CHECK VS Code applied Unity material and Renderer keywords to the Pass preview and resolved both active definitions.');
};
