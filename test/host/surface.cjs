const vscode = require('vscode');
const assert = require('node:assert/strict');

exports.run = async function () {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'Legacy.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const offset = doc.getText().indexOf('surf Standard');
    const definitions = await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider', uri, doc.positionAt(offset + 1)
    );
    assert.equal(definitions[0]?.uri.fsPath, uri.fsPath);
    assert.equal(doc.getText(definitions[0].range), 'surf');
    assert.equal(doc.offsetAt(definitions[0].range.start), doc.getText().indexOf('surf(Input'));

    const isUnity7 = process.env.ADA_UNITY_VERSION.startsWith('7000.');
    const expected = '#pragma surface';
    const diagnostic = () => vscode.languages.getDiagnostics(uri)
        .find(item => item.source === 'UnityShaderAda' && item.message.includes('Surface Shaders'));
    const deadline = Date.now() + (isUnity7 ? 10000 : 1200);
    while (Date.now() < deadline) {
        const issue = diagnostic();
        if (isUnity7 && issue) {
            assert.equal(doc.getText(issue.range), expected);
            assert.equal(issue.severity, vscode.DiagnosticSeverity.Error);
            return;
        }
        assert.equal(issue, undefined, 'Surface pragma is supported in Unity 6.7 Built-in');
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(isUnity7, false, 'Expected a Surface Shader diagnostic on the legacy pragma');
};
