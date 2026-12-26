const assert = require('node:assert/strict');
const {readFileSync, writeFileSync} = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'PropertyColors.shader');
    const saved = readFileSync(uri.fsPath, 'utf8');
    const editor = await vscode.window.showTextDocument(uri);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const colors = await vscode.commands.executeCommand('vscode.executeDocumentColorProvider', uri);
    assert.equal(colors.length, 1, JSON.stringify(colors));
    const [{range, color}] = colors;
    const rgba = ({red, green, blue, alpha}) => [red, green, blue, alpha];
    assert.deepEqual(rgba(color), [1, 0.5, 0.25, 1]);
    assert.equal(editor.document.getText(range), '(1, /* green */ 0.5,\r\n            .25, 1)');

    const selected = new vscode.Color(0.125, 0.75, 0.25, 0.9);
    const options = await vscode.commands.executeCommand('vscode.executeColorPresentationProvider', selected, {uri, range});
    assert.equal(options.length, 1);
    assert.ok(options[0].textEdit.range.isEqual(range));
    assert.equal(options[0].textEdit.newText, '(0.125, /* green */ 0.75,\r\n            .25, 0.9)');
    await editor.edit(edit => edit.replace(range, options[0].textEdit.newText));
    const edited = editor.document.getText();
    assert.equal(edited, saved.replace('(1, /* green */ 0.5,\r\n            .25, 1)', options[0].textEdit.newText));
    assert.equal(readFileSync(uri.fsPath, 'utf8'), saved);
    const [updated] = await vscode.commands.executeCommand('vscode.executeDocumentColorProvider', uri);
    assert.deepEqual(rgba(updated.color), rgba(selected));
    if (process.env.ADA_COLOR_RESULT) writeFileSync(process.env.ADA_COLOR_RESULT, edited);
    console.log('ADA_CHECK ShaderLab RGBA picker preserved comments and layout and left the fixture on disk unchanged.');
};
