const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Calls.shader'));
    await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    async function help(marker) {
        const offset = doc.getText().indexOf(marker);
        assert.ok(offset >= 0);
        return vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', doc.uri, doc.positionAt(offset));
    }
    const nested = await help('3), 4');
    assert.equal(nested.activeParameter, 1);
    assert.match(nested.signatures[nested.activeSignature].label, /^float InnerFixture/);
    const outer = await help('4);');
    assert.equal(outer.activeParameter, 2);
    assert.equal(outer.signatures.length, 2);
    assert.match(outer.signatures[outer.activeSignature].label, /float c\)$/);
    console.log('ADA_CHECK HLSL overload signatures and nested active argument from a resolved include');
};
