const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'Preprocessor.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    const original = doc.getText();
    const lines = original.split('\n');
    const options = {tabSize: 2, insertSpaces: true};
    const config = vscode.workspace.getConfiguration('unityShaderAda.formatting', uri);
    const format = () => vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', uri, options);

    async function apply(edits) {
        const edit = new vscode.WorkspaceEdit();
        edit.set(uri, edits);
        assert.ok(await vscode.workspace.applyEdit(edit));
    }

    const directives = [5, 7, 10, 12, 13, 15];
    const bodies = [6, 9, 11, 14];
    function expected(directiveIndent, bodyIndent) {
        const output = [...lines];
        directives.forEach((line, i) => {
            output[line] = ' '.repeat(directiveIndent[i]) + lines[line].trimStart();
        });
        bodies.forEach((line, i) => {
            output[line] = ' '.repeat(bodyIndent[i]) + lines[line].trimStart();
        });
        return output;
    }

    assert.equal(config.get('preprocessorStyle'), 'hierarchy');
    const modes = [
        ['hierarchy', [10, 12, 12, 12, 10, 10], [12, 14, 14, 12]],
        ['followCode', [10, 10, 10, 10, 10, 10], [10, 10, 10, 10]],
        ['flushLeft', [0, 0, 0, 0, 0, 0], [10, 10, 10, 10]],
        ['preservePreprocessor', [1, 3, 5, 3, 1, 1], [10, 10, 10, 10]]
    ];
    for (const [mode, directiveIndent, bodyIndent] of modes) {
        if (mode !== 'hierarchy') {
            await apply([vscode.TextEdit.replace(
                new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), original)]);
            await config.update('preprocessorStyle', mode, vscode.ConfigurationTarget.Workspace);
        }
        const edits = await format();
        assert.ok(edits?.length > 0);
        await apply(edits);
        assert.equal(doc.getText(), expected(directiveIndent, bodyIndent).join('\n'), mode);
        assert.equal((await format())?.length ?? 0, 0, mode + ' should be idempotent');
    }

    await apply([vscode.TextEdit.replace(
        new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), original)]);
    await config.update('preprocessorStyle', 'hierarchy', vscode.ConfigurationTarget.Workspace);
    const selection = new vscode.Range(11, 0, 12, 0);
    const edits = await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', uri, selection, options);
    assert.ok(edits.length > 0);
    assert.ok(edits.every(edit => selection.contains(edit.range)));
    await apply(edits);
    const scoped = [...lines];
    scoped[11] = ' '.repeat(14) + lines[11].trimStart();
    assert.equal(doc.getText(), scoped.join('\n'));
    console.log('ADA_CHECK preprocessor formatting modes, continuation, scoped range and idempotence');
};
