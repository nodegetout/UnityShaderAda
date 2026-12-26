const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Consumer.shader'));
    await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const full = doc.getText();
    const sourceUri = vscode.Uri.joinPath(root, 'Assets', 'Source.shader');
    const source = await vscode.workspace.openTextDocument(sourceUri);

    for (const [reference, expected, candidate] of [
        ['UsePass "Fixtures/Source/FORWARD"', 'Forward', 'Fixtures/Source/FORWARD'],
        ['Fallback "Fixtures/Source"', 'Fixtures/Source', 'Fixtures/Source'],
    ]) {
        const offset = full.indexOf(reference) + reference.indexOf('"') + 1;
        const results = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, doc.positionAt(offset + 2));
        assert.equal(results[0]?.uri.fsPath, sourceUri.fsPath);
        assert.equal(source.getText(results[0].range), expected);
        const candidates = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, doc.positionAt(offset + 2));
        assert.ok(candidates.items.some(item => item.label === candidate), candidate);
    }

    const symbols = await vscode.commands.executeCommand('vscode.executeWorkspaceSymbolProvider', 'Fixtures/Source');
    assert.ok(symbols.some(symbol => symbol.name === 'Fixtures/Source/FORWARD'));
    const edit = new vscode.WorkspaceEdit();
    edit.replace(sourceUri, new vscode.Range(source.positionAt(source.getText().indexOf('Forward')),
        source.positionAt(source.getText().indexOf('Forward') + 'Forward'.length)), 'Shadow');
    assert.ok(await vscode.workspace.applyEdit(edit));
    const changed = await vscode.commands.executeCommand('vscode.executeWorkspaceSymbolProvider', 'Fixtures/Source');
    assert.ok(changed.some(symbol => symbol.name === 'Fixtures/Source/SHADOW'));
    assert.ok(!changed.some(symbol => symbol.name === 'Fixtures/Source/FORWARD'));
    console.log('ADA_CHECK Fallback and UsePass completion, definition and unsaved workspace symbol index');
};
