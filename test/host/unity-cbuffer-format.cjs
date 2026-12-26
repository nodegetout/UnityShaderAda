const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'CBufferFormat.shader');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const doc = await vscode.workspace.openTextDocument(uri);
    const config = vscode.workspace.getConfiguration('unityShaderAda.formatting', uri);
    const before = doc.getText();
    const options = {tabSize: 4, insertSpaces: true};
    const format = () => vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', uri, options);

    assert.equal(config.get('indentCbuffer'), false);
    assert.equal((await format())?.length ?? 0, 0);
    await config.update('indentCbuffer', true, vscode.ConfigurationTarget.Workspace);

    const edits = await format();
    assert.ok(edits?.length > 0, 'expected a CBUFFER body indentation edit');
    const change = new vscode.WorkspaceEdit();
    change.set(uri, edits);
    assert.ok(await vscode.workspace.applyEdit(change));
    assert.match(before, /^ {16}float4 _Tint;$/m);
    assert.equal(doc.getText(), before.replace(/^ {16}float4 _Tint;$/m, '                    float4 _Tint;'));
    assert.equal((await format())?.length ?? 0, 0);
    assert.ok(await doc.save());
    console.log('ADA_CHECK saved the opt-in CBUFFER formatting result; only the body changed');
};
