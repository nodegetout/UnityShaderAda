const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'TagsFormat.shader');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const doc = await vscode.workspace.openTextDocument(uri);
    const config = vscode.workspace.getConfiguration('unityShaderAda.formatting', uri);
    await config.update('tagsSingleLine', true, vscode.ConfigurationTarget.Workspace);

    const edits = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', uri, {
        tabSize: 4, insertSpaces: true
    });
    assert.ok(edits?.length > 0, 'expected Tag block edits');
    const change = new vscode.WorkspaceEdit();
    change.set(uri, edits);
    assert.ok(await vscode.workspace.applyEdit(change));
    assert.match(doc.getText(), /^ +Tags \{ "Queue" = "Geometry" "RenderType" = "Opaque" "AdaTag" = "SubShader Value" \}$/m);
    assert.match(doc.getText(), /^ +Tags \{ "LightMode" = "Always" "AdaPassTag" = "Pass Value" \}$/m);
    assert.ok(await doc.save());
    console.log('ADA_CHECK Saved the formatted Unity ShaderLab Tags fixture');
};
