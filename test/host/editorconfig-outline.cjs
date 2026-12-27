const assert = require('node:assert/strict');
const vscode = require('vscode');

const options = {tabSize: 8, insertSpaces: false};
const target = vscode.ConfigurationTarget.Workspace;

async function apply(document, edits) {
    const change = new vscode.WorkspaceEdit();
    change.set(document.uri, edits);
    assert.ok(await vscode.workspace.applyEdit(change));
}

function formatting(document) {
    return vscode.commands.executeCommand('vscode.executeFormatDocumentProvider', document.uri, options);
}

async function formatInEditor(document) {
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand('editor.action.formatDocument');
}

function symbols(document) {
    return vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', document.uri);
}

function assertSymbol(document, symbol, name, kind, range) {
    assert.equal(symbol.name, name);
    assert.equal(symbol.kind, kind);
    assert.equal(document.getText(symbol.selectionRange), name);
    assert.equal(document.getText(symbol.range), range);
}

exports.run = async () => {
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, include, range] = await Promise.all([
        open('NamespaceBinding.shader'), open('NamespaceBinding.compute'), open('NamespaceBindings.hlsl'), open('Range.hlsl'),
    ]);

    const [declaredShader] = await symbols(shader);
    const program = declaredShader.children.find(symbol => symbol.name === 'SubShader').children
        .find(symbol => symbol.name.startsWith('Pass')).children.find(symbol => symbol.name === 'HLSLPROGRAM');
    const [fragmentTypes] = program.children;
    assertSymbol(shader, fragmentTypes, 'FragmentTypes', vscode.SymbolKind.Namespace,
        'namespace FragmentTypes { typedef float Scalar; }');
    const [kernel, computeTypes] = await symbols(compute);
    assert.equal(compute.getText(kernel.selectionRange), 'ObserveNamespace');
    assertSymbol(compute, computeTypes.children[0], 'Scalar', vscode.SymbolKind.TypeParameter, 'typedef float Scalar;');
    const [first, second, reopened] = await symbols(include);
    assert.deepEqual([first.name, second.name, reopened.name], ['First', 'Second', 'First']);
    assert.ok(reopened.range.start.isAfter(first.range.end));
    const nested = first.children.find(symbol => symbol.name === 'Nested');
    assertSymbol(include, nested.children[0], 'NestedValue', vscode.SymbolKind.TypeParameter, 'typedef float NestedValue;');
    assert.equal(nested.children[1].children[0].name, 'nestedValue');

    // Query the same document again after an unsaved edit and verify the physical declaration span.
    const unsaved = new vscode.WorkspaceEdit();
    unsaved.replace(include.uri, nested.children[0].selectionRange, 'UnsavedValue');
    assert.ok(await vscode.workspace.applyEdit(unsaved));
    const [modified] = await symbols(include);
    const editedNested = modified.children.find(symbol => symbol.name === 'Nested');
    assertSymbol(include, editedNested.children[0], 'UnsavedValue', vscode.SymbolKind.TypeParameter, 'typedef float UnsavedValue;');
    const restore = new vscode.WorkspaceEdit();
    restore.replace(include.uri, editedNested.children[0].selectionRange, 'NestedValue');
    assert.ok(await vscode.workspace.applyEdit(restore));

    assert.equal(shader.eol, vscode.EndOfLine.CRLF);
    await formatInEditor(shader);
    assert.match(shader.getText(), /^Shader .*\n\{\n {2}SubShader\n {2}\{/);
    assert.match(shader.getText(), / {4}Tags \{ "RenderType" = "Opaque" \}/);
    assert.match(shader.getText(), / {10}FragmentTypes::Scalar observed = 2 \*/);
    assert.ok(shader.getText().includes('#define ADA_KEEP_VALUE(x) ( \\\n  (x) + 0)'));
    assert.equal(shader.eol, vscode.EndOfLine.LF);

    const shaderSettings = vscode.workspace.getConfiguration('unityShaderAda.formatting', {uri: shader.uri, languageId: shader.languageId});
    const editorSettings = vscode.workspace.getConfiguration('editor', {uri: shader.uri, languageId: shader.languageId});
    await shaderSettings.update('braceStyle', 'attach', target, true);
    await shaderSettings.update('tagsSingleLine', false, target, true);
    await editorSettings.update('tabSize', 3, target, true);
    await editorSettings.update('insertSpaces', true, target, true);
    await apply(shader, await formatting(shader));
    assert.match(shader.getText(), /^Shader .* \{\n {3}SubShader \{/);
    assert.match(shader.getText(), / {6}Tags \{ "RenderType" = "Opaque" \}/);
    await shaderSettings.update('braceStyle', undefined, target, true);
    await shaderSettings.update('tagsSingleLine', undefined, target, true);
    await editorSettings.update('tabSize', undefined, target, true);
    await editorSettings.update('insertSpaces', undefined, target, true);
    await apply(shader, await formatting(shader));
    assert.match(shader.getText(), /^Shader .*\n\{\n {2}SubShader\n {2}\{/);

    await formatInEditor(compute);
    await apply(include, await formatting(include));
    assert.match(compute.getText(), /namespace ComputeTypes \{\r\n\ttypedef float Scalar;/);
    assert.match(compute.getText(), /\r\n\tComputeTypes::Scalar observed = 2 \*/);
    assert.ok(!/\r\n$/.test(compute.getText()));
    assert.equal(compute.eol, vscode.EndOfLine.CRLF);
    assert.match(include.getText(), /\n   namespace First\n   \{\n {6}typedef float FirstValue;/);
    assert.ok(include.getText().endsWith('\n'));

    const rangeBefore = range.getText();
    const selected = new vscode.Range(2, 0, 4, 0);
    const rangeEdits = await vscode.commands.executeCommand('vscode.executeFormatRangeProvider', range.uri, selected, options);
    assert.ok(rangeEdits.length);
    assert.ok(rangeEdits.every(edit => selected.contains(edit.range) && edit.newEol === undefined));
    await apply(range, rangeEdits);
    assert.equal(range.getText(), rangeBefore.replace('x=1;  \r\nx+=2;', '      x = 1;\r\n      x += 2;'));

    for (const document of [shader, compute, include]) {
        assert.equal((await formatting(document))?.length ?? 0, 0);
        assert.ok(await document.save());
    }
    console.log('PASS: declaration outline ranges and unsaved updates, EditorConfig overrides, selected lines, saved formatting and idempotence.');
};
