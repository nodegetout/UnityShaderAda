const vscode = require('vscode');
const assert = require('node:assert/strict');

exports.run = async function () {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, '../external/Bridge.hlsl');
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const results = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri,
        doc.positionAt(doc.getText().indexOf('ApplyMath') + 1));
    assert.equal(results[0]?.uri.fsPath, vscode.Uri.joinPath(root, 'Packages/com.example.math/Functions.hlsl').fsPath);
};
