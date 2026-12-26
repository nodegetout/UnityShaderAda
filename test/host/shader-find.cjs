const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const csharp = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'ShaderLookup.cs'));
    const shader = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'NameSource.shader'));
    assert.equal(csharp.languageId, 'csharp');
    await vscode.window.showTextDocument(csharp);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const name = 'Hidden/UnityShaderAda/NameSource';
    const offset = csharp.getText().indexOf(name);
    assert.ok(offset > 0);
    const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', csharp.uri, csharp.positionAt(offset + 1));
    assert.equal(definitions[0]?.uri.fsPath, shader.uri.fsPath);
    assert.equal(shader.getText(definitions[0].range), name);

    const completions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', csharp.uri, csharp.positionAt(offset + 8));
    const match = completions.items.find(item => item.label === name);
    assert.ok(match);
    assert.equal(match.insertText, name);
    assert.equal(csharp.getText(match.range), name);
    assert.equal(csharp.isDirty, false);
    console.log('ADA_CHECK Shader.Find literal navigation and completion with only UnityShaderAda');
};
