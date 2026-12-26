const vscode = require('vscode');
const assert = require('node:assert/strict');

exports.run = async function () {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'Legacy.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        const diagnostic = vscode.languages.getDiagnostics(uri).find(item => item.source === 'UnityShaderAda');
        if (diagnostic) {
            assert.equal(doc.getText(diagnostic.range), '#pragma surface');
            assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('Expected a Surface Shader diagnostic on the legacy pragma');
};
