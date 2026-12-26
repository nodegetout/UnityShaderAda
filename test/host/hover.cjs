const vscode = require('vscode');
const assert = require('node:assert/strict');

exports.run = async function () {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets/Example.shader');
    await vscode.workspace.openTextDocument(uri);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const result = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(0, 3));
    const text = result.flatMap(hover => hover.contents.map(item => item.value)).join('\n');
    assert.ok(text.includes(process.env.ADA_UNITY_VERSION), text);
    assert.ok(text.includes('Built-in'), text);
};
