const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const shader = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Format.shader'));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const spaces = {tabSize: 2, insertSpaces: true};
    const rangeEdits = await vscode.commands.executeCommand(
        'vscode.executeFormatRangeProvider', shader.uri, new vscode.Range(5, 0, 6, 0), spaces
    );
    assert.equal(rangeEdits.length, 1);
    assert.ok(rangeEdits[0].range.isEqual(new vscode.Range(5, 0, 5, 0)));
    assert.equal(rangeEdits[0].newText, '          ');

    const documentEdits = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', shader.uri, spaces);
    const apply = new vscode.WorkspaceEdit();
    apply.set(shader.uri, documentEdits);
    assert.ok(await vscode.workspace.applyEdit(apply));
    assert.equal(shader.getText(), [
        'Shader "Fixture/Format" {',
        '  SubShader {',
        '    Pass {',
        '      HLSLPROGRAM',
        '        float4 fragment() : SV_Target {',
        '          return 1;',
        '        }',
        '      ENDHLSL',
        '    }',
        '  }',
        '}',
        '',
    ].join('\r\n'));
    const repeatedEdits = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', shader.uri, spaces);
    assert.equal(repeatedEdits?.length ?? 0, 0);

    const hlsl = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Format.hlsl'));
    const hlslEdits = await vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', hlsl.uri,
        {tabSize: 4, insertSpaces: false});
    assert.equal(hlslEdits.length, 1);
    assert.equal(hlslEdits[0].newText, '\t');
    console.log('PASS: ShaderLab document and range formatting, CRLF, idempotence, and standalone HLSL tabs.');
};
