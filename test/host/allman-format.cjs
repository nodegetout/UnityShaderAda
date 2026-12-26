const assert = require('node:assert/strict');
const vscode = require('vscode');

const spaces = {tabSize: 2, insertSpaces: true};

async function apply(doc, edits) {
    const change = new vscode.WorkspaceEdit();
    change.set(doc.uri, edits);
    assert.ok(await vscode.workspace.applyEdit(change));
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const shader = await open('Allman.shader');
    const config = vscode.workspace.getConfiguration('unityShaderAda.formatting', shader.uri);
    const documentEdits = () => vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', shader.uri, spaces);
    assert.equal(config.inspect('braceStyle')?.defaultValue, 'preserve');
    assert.equal((await documentEdits())?.length ?? 0, 0);

    await config.update('braceStyle', 'allman', vscode.ConfigurationTarget.Workspace);
    await config.update('tagsSingleLine', true, vscode.ConfigurationTarget.Workspace);
    const full = await documentEdits();
    assert.ok(full.length);
    await apply(shader, full);
    assert.equal(shader.eol, vscode.EndOfLine.CRLF);
    assert.equal(shader.getText().replace(/\r\n/g, '').includes('\n'), false);
    assert.match(shader.getText(), /^Shader "Hidden\/UnityShaderAda\/AllmanSmoke"\r\n\{\r\n  SubShader\r\n  \{/);
    assert.ok(shader.getText().includes('Tags { "RenderType" = "Opaque" }'));
    assert.ok(shader.getText().includes('float4 Frag() : SV_Target\r\n        { // Color'));
    assert.equal((await documentEdits())?.length ?? 0, 0);
    assert.ok(await shader.save());

    const rangeDocument = await open('Range.hlsl');
    const selected = new vscode.Range(1, 0, 4, 0);
    const edits = await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', rangeDocument.uri, selected, spaces);
    assert.ok(edits.length);
    assert.ok(edits.every(edit => selected.contains(edit.range)));
    await apply(rangeDocument, edits);
    assert.equal(rangeDocument.getText(), [
        'void First() {',
        '  if (selected)',
        '  {',
        '    return;',
        '  }',
        '  if (unselected) {',
        '  }',
        '}',
        '',
    ].join('\r\n'));
    const again = await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', rangeDocument.uri,
        new vscode.Range(1, 0, 5, 0), spaces);
    assert.equal(again?.length ?? 0, 0);
    console.log('PASS: default brace style, Allman CRLF document and range formatting, Tags coexistence and idempotence.');
};
