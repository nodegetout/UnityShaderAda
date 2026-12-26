const vscode = require('vscode');
const assert = require('node:assert/strict');

exports.run = async function () {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'Passes.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    for (const entry of doc.getText().matchAll(/#pragma vertex (vert)/g)) {
        const from = entry.index + entry[0].length - entry[1].length;
        const expected = doc.getText().indexOf('vert()', from);
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider', uri, doc.positionAt(from));
        assert.equal(definitions[0]?.uri.fsPath, uri.fsPath);
        assert.equal(doc.offsetAt(definitions[0].range.start), expected);
    }

    const fix = '#pragma fragment included';
    const typo = doc.getText().indexOf('#pragma fragment misspelled');
    const include = doc.getText().lastIndexOf('Entries.hlsl');
    const waitForIssue = async (line, message) => {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
            const issues = vscode.languages.getDiagnostics(uri).filter(d => d.source === 'UnityShaderAda');
            if (issues.length === 1 && issues[0].range.start.line === line && issues[0].message.includes(message))
                return issues[0];
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert.fail('Expected exactly one diagnostic on line ' + line + ' for ' + message);
    };

    const missing = await waitForIssue(doc.positionAt(typo).line, 'Entry function not found');
    assert.equal(doc.getText(missing.range), 'misspelled');
    assert.ok(await editor.edit(edit => {
        edit.insert(new vscode.Position(0, 0), '// unsaved edit\n');
        edit.replace(new vscode.Range(doc.positionAt(typo), doc.positionAt(typo + '#pragma fragment misspelled'.length)), fix);
        edit.replace(new vscode.Range(doc.positionAt(include), doc.positionAt(include + 'Entries.hlsl'.length)), 'Absent.hlsl');
    }));
    assert.ok(doc.isDirty);
    const unresolved = await waitForIssue(doc.positionAt(doc.getText().indexOf('Absent.hlsl')).line, 'Include could not be resolved');
    assert.equal(doc.getText(unresolved.range), 'Absent.hlsl');
};
