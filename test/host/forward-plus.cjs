const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async function () {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'ForwardPlus.shader');
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        const diagnostics = vscode.languages.getDiagnostics(uri)
            .filter(item => item.source === 'UnityShaderAda');
        // Both projects report the missing include. Wait for this common diagnostic
        // before checking for the absence of an unrelated version warning.
        if (diagnostics.some(item => document.getText(item.range) === 'MissingFixture.hlsl')) {
            const warnings = diagnostics.filter(item => item.message.includes('_FORWARD_PLUS'));
            assert.equal(warnings.length, Number(process.env.ADA_EXPECT_FORWARD_PLUS_WARNING));
            if (warnings.length) {
                const [warning] = warnings;
                assert.equal(document.getText(warning.range), '_FORWARD_PLUS');
                const source = document.getText();
                const offset = source.indexOf('_FORWARD_PLUS', source.indexOf('multi_compile_fragment'));
                assert.equal(document.offsetAt(warning.range.start), offset);
                assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
                assert.match(warning.message, /_CLUSTER_LIGHT_LOOP/);
            }
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('Timed out waiting for the shared include diagnostic');
};
