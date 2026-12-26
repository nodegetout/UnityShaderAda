const assert = require('node:assert/strict');
const {readdir} = require('node:fs/promises');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const rootFiles = await readdir(root.fsPath);
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Example.shader'));
    await vscode.window.showTextDocument(doc);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();

    const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(0, 0));
    const snippets = result.items.filter(item => item.kind === vscode.CompletionItemKind.Snippet).map(item =>
        typeof item.label === 'string' ? item.label : item.label.label);
    assert.ok(snippets.includes('shaderada-pass'));
    assert.ok(snippets.includes('shaderada-property'));

    const shaderUri = await vscode.commands.executeCommand('unityShaderAda.newShader',
        {kind: 'urp-unlit', name: 'Tests/Generated'});
    const shader = await vscode.workspace.openTextDocument(shaderUri);
    assert.equal(shader.uri.scheme, 'untitled');
    assert.equal(shader.languageId, 'shaderlab');
    assert.match(shader.getText(), /Shader "Tests\/Generated"/);
    assert.match(shader.getText(), /Core\.hlsl/);

    const computeUri = await vscode.commands.executeCommand('unityShaderAda.newShader', {kind: 'compute'});
    const compute = await vscode.workspace.openTextDocument(computeUri);
    assert.equal(compute.uri.scheme, 'untitled');
    assert.equal(compute.languageId, 'hlsl');
    assert.match(compute.getText(), /#pragma kernel WriteIndex/);
    assert.deepEqual(await readdir(root.fsPath), rootFiles);
    console.log('ADA_CHECK ShaderLab snippets and new unsaved ShaderLab/Compute documents');
};
