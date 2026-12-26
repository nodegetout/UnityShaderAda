const assert = require('node:assert/strict');
const vscode = require('vscode');

const spaces = {tabSize: 2, insertSpaces: true};
const collapse = (source, pattern, value) => {
    assert.ok(source.includes(pattern), pattern);
    return source.replace(pattern, value);
};

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Tags.shader'));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const original = doc.getText();
    const documentEdits = () => vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', doc.uri, spaces);
    const apply = async edits => {
        const change = new vscode.WorkspaceEdit();
        change.set(doc.uri, edits);
        assert.ok(await vscode.workspace.applyEdit(change));
    };
    const formatRange = (start, end) => vscode.commands.executeCommand(
        'vscode.executeFormatRangeProvider', doc.uri, new vscode.Range(start, end), spaces);

    const config = vscode.workspace.getConfiguration('unityShaderAda.formatting', doc.uri);
    assert.equal(config.get('tagsSingleLine'), false);
    assert.equal((await documentEdits())?.length ?? 0, 0);

    await config.update('tagsSingleLine', true, vscode.ConfigurationTarget.Workspace);
    const find = text => {
        const offset = original.indexOf(text);
        assert.ok(offset >= 0, text);
        return doc.positionAt(offset);
    };
    const subshader = '    Tags {\r\n      "Queue" = "Geometry"\r\n      "RenderType" = "Opaque"\r\n    }';
    const pass = '      Tags {\r\n        "LightMode" = "Always"\r\n      }';
    const passStart = find(pass);
    const passEnd = doc.positionAt(doc.offsetAt(passStart) + pass.length);
    const partial = await formatRange(passStart, new vscode.Position(passEnd.line, 0));
    assert.equal(partial?.length ?? 0, 0, 'closing brace outside selection');

    // Include the complete pass block, ending at the start of the next line.
    const scoped = await formatRange(passStart, new vscode.Position(passEnd.line + 1, 0));
    assert.ok(scoped.length > 0);
    assert.ok(scoped.every(edit => edit.range.start.isAfterOrEqual(passStart) &&
        edit.range.end.isBeforeOrEqual(new vscode.Position(passEnd.line + 1, 0))));
    await apply(scoped);
    const passOnly = collapse(original, pass, '      Tags { "LightMode" = "Always" }');
    assert.equal(doc.getText(), passOnly);

    const entire = await documentEdits();
    assert.ok(entire.length > 0);
    await apply(entire);
    assert.equal(doc.getText(), collapse(passOnly, subshader,
        '    Tags { "Queue" = "Geometry" "RenderType" = "Opaque" }'));
    assert.equal((await documentEdits())?.length ?? 0, 0);
    assert.equal(doc.eol, vscode.EndOfLine.CRLF);
    console.log('ADA_CHECK ShaderLab Tags default, opt-in, range, CRLF, preservation and idempotence');
};
