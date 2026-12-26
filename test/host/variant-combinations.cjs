const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const shader = await vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(root, 'Assets', 'Combinations.shader'));
    const editor = await vscode.window.showTextDocument(shader);

    async function expectCount(pass, declarationProduct, status) {
        const marker = pass + '-count-caret';
        const offset = shader.getText().indexOf(marker);
        assert.ok(offset >= 0, marker);
        const caret = shader.positionAt(offset);
        editor.selection = new vscode.Selection(caret, caret);
        const result = await vscode.commands.executeCommand('unityShaderAda.showVariantCombinations');
        assert.ok(result, 'Missing combination count for ' + pass);
        assert.deepEqual(
            {declarationProduct: result.declarationProduct, status: result.status, capped: result.capped},
            {declarationProduct, status, capped: false},
            pass
        );
    }

    await expectCount('exact', '6', 'exact');
    await expectCount('repeated', '6', 'upper-bound');
    await expectCount('stripped', '0', 'exact');
    await expectCount('incomplete', '3', 'incomplete');
    await expectCount('exact', '6', 'exact');
    assert.equal(shader.isDirty, false);
    console.log('ADA_CHECK variant combinations: exact, repeated keyword bound, stripped zero, incomplete subtotal');
};
