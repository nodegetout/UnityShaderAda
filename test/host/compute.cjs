const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'KernelSmoke.compute'));
    await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const source = doc.getText();
    const pragma = doc.positionAt(source.indexOf('#pragma kernel FirstKernel') + '#pragma kernel '.length);
    const completions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, pragma);
    assert.ok(completions.items.some(item => item.label === 'FirstKernel' && item.kind === vscode.CompletionItemKind.Function));
    assert.ok(completions.items.some(item => item.label === 'SecondKernel' && item.kind === vscode.CompletionItemKind.Function));
    const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, pragma);
    assert.equal(definitions[0]?.uri.fsPath, doc.uri.fsPath);
    assert.match(doc.lineAt(definitions[0].range.start.line).text, /void FirstKernel\(/);
    const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri);
    assert.deepEqual(symbols.map(item => item.name), ['FirstKernel', 'SecondKernel']);

    const typo = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Missing.compute'));
    await vscode.window.showTextDocument(typo);
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
        const diagnostic = vscode.languages.getDiagnostics(typo.uri).find(item => item.source === 'UnityShaderAda');
        if (diagnostic) {
            assert.equal(typo.getText(diagnostic.range), 'Misspelled');
            assert.match(diagnostic.message, /Compute kernel function not found/);
            console.log('ADA_CHECK compute kernel completion, definition, outline and diagnostics');
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('Missing kernel diagnostic did not arrive');
};
