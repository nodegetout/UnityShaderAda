// Executed by the installed VS Code extension host. The launcher supplies an isolated project.
const assert = require('node:assert/strict');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async function () {
    const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
    const uri = vscode.Uri.file(path.join(root, 'Assets/Example.shader'));
    const doc = await vscode.workspace.openTextDocument(uri);
    if (process.env.ADA_UNITY_LANGUAGE_TEST) assert.equal(doc.languageId, 'UnityShader');
    const ext = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await ext.activate();

    async function definition(text) {
        const offset = doc.getText().indexOf(text);
        assert.ok(offset >= 0, text);
        const results = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider', uri, doc.positionAt(offset + 1));
        assert.ok(results.length, 'No definition for ' + text);
        return results[0];
    }

    const entry = await definition('vert\n');
    assert.equal(entry.uri.fsPath, uri.fsPath);
    assert.equal(doc.getText(entry.range), 'vert');
    const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
    const name = /^\s*Shader\s+"([^"]+)"/.exec(doc.getText())?.[1];
    assert.ok(name);
    assert.equal(symbols[0]?.name, 'Shader ' + name);
    const subShader = symbols[0]?.children.find(symbol => symbol.name === 'SubShader');
    const pass = subShader?.children.find(symbol => /^Pass(?: |$)/.test(symbol.name));
    assert.ok(pass);
    assert.ok(pass.children.some(symbol => symbol.name === 'HLSLPROGRAM'));
    const pragma = doc.positionAt(doc.getText().indexOf('#pragma vertex') + '#pragma '.length);
    const completions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, pragma);
    assert.ok(completions.items.some(item => item.label === 'fragment'));
    const library = await definition('ApplyTransform(p)');
    assert.equal(path.basename(library.uri.fsPath), 'Math.hlsl');

    const include = await vscode.workspace.openTextDocument(library.uri);
    const edit = new vscode.WorkspaceEdit();
    edit.insert(include.uri, new vscode.Position(0,0), '// unsaved line\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    const moved = await definition('ApplyTransform(p)');
    assert.equal(moved.range.start.line, library.range.start.line + 1);

    if (process.env.ADA_LIBRARY_SYMBOL) {
        const real = await definition(process.env.ADA_LIBRARY_SYMBOL);
        assert.equal(path.basename(real.uri.fsPath), process.env.ADA_LIBRARY_FILE);
        assert.ok(real.uri.fsPath.startsWith(process.env.ADA_EDITOR_ROOT), real.uri.fsPath);
    }
};
