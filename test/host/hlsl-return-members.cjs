const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const vscode = require('vscode');

function fieldPosition(doc, expression, field, inside = 0) {
    const start = doc.getText().indexOf(expression);
    const fieldIndex = expression.indexOf('.' + field);
    assert.ok(start >= 0 && fieldIndex >= 0, expression + ' .' + field);
    return doc.positionAt(start + fieldIndex + 1 + inside);
}

const itemName = item => typeof item.label === 'string' ? item.label : item.label.label;

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('ReturnMembers.shader');
    const include = await open('ReturnPayload.hlsl');
    const rejected = await open('RejectedReturnMembers.hlsl');
    await vscode.workspace.getConfiguration('editor').update(
        'wordBasedSuggestions', 'off', vscode.ConfigurationTarget.Workspace);
    await vscode.window.showTextDocument(shader);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    async function completions(doc, expression, field, inside = 0) {
        const position = fieldPosition(doc, expression, field, inside);
        const response = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, position);
        return response?.items ?? [];
    }
    async function definitions(doc, expression, field) {
        const result = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider', doc.uri, fieldPosition(doc, expression, field, 1));
        return result ?? [];
    }
    async function check(expression, field, expectedFields, declaration) {
        const items = await completions(shader, expression, field);
        assert.deepEqual(items.map(itemName).sort(), [...expectedFields].sort(), expression);
        const hits = await definitions(shader, expression, field);
        assert.equal(hits.length, 1, expression);
        assert.equal(realpathSync(hits[0].uri.fsPath), realpathSync(include.uri.fsPath), expression);
        assert.equal(include.getText(hits[0].range), field);
        assert.match(include.lineAt(hits[0].range.start.line).text, declaration);
    }

    const scalar = 'BuildPayload(1.0).returnedColor';
    const vector = 'BuildPayload(float2(1, 2)).alternateColor';
    const nested = 'BuildPayload(2.0).inner.nestedTint';
    const noArgs = 'MakePayload().returnedColor';
    await check(scalar, 'returnedColor', ['returnedColor', 'inner'], /\breturnedColor\s*;/);
    await check(vector, 'alternateColor', ['alternateColor'], /\balternateColor\s*;/);
    await check(nested, 'inner', ['returnedColor', 'inner'], /\bReturnNested\s+inner\s*;/);
    await check(nested, 'nestedTint', ['nestedTint'], /\bnestedTint\s*;/);
    await check(noArgs, 'returnedColor', ['returnedColor', 'inner'], /\breturnedColor\s*;/);

    const result = await completions(shader, scalar, 'returnedColor', 4);
    const item = result.find(entry => itemName(entry) === 'returnedColor');
    assert.ok(item, 'Expected completion in the middle of returnedColor');
    assert.equal(shader.getText(item.range?.replacing ?? item.range), 'returnedColor');

    const hovering = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider', shader.uri, fieldPosition(shader, nested, 'nestedTint', 1));
    const hoverText = hovering.flatMap(hit => hit.contents.map(content =>
        typeof content === 'string' ? content : content.value)).join('\n');
    assert.match(hoverText, /\bfloat[1-4]?\s+nestedTint\b/);

    for (const expression of [
        'MissingPayload(1.0).returnedColor',
        'graph.BuildPayload(1.0).returnedColor',
        'BuildPayload(UnknownArgument()).returnedColor',
    ]) {
        assert.deepEqual(await completions(rejected, expression, 'returnedColor'), [], expression);
        assert.deepEqual(await definitions(rejected, expression, 'returnedColor'), [], expression);
    }

    const refs = await vscode.commands.executeCommand(
        'vscode.executeReferenceProvider', shader.uri, fieldPosition(shader, scalar, 'returnedColor', 1));
    for (const expression of [scalar, noArgs]) {
        const start = fieldPosition(shader, expression, 'returnedColor');
        assert.ok(refs.some(hit => realpathSync(hit.uri.fsPath) === realpathSync(shader.uri.fsPath) &&
            hit.range.start.isEqual(start) && shader.getText(hit.range) === 'returnedColor'), expression);
    }
    assert.ok(!refs.some(hit => realpathSync(hit.uri.fsPath) === realpathSync(shader.uri.fsPath) &&
        hit.range.start.isEqual(fieldPosition(shader, vector, 'alternateColor'))));

    assert.equal(shader.isDirty, false);
    const originalShader = shader.getText();
    const originalInclude = include.getText();
    const field = 'nestedTint';
    const renamed = 'renamedNestedTint';
    const expectedRanges = [
        [shader, fieldPosition(shader, nested, field)],
        [include, fieldPosition(include, 'payload.inner.nestedTint =', field)],
    ];
    const declarationOffset = originalInclude.indexOf('float4 nestedTint;');
    assert.ok(declarationOffset >= 0, 'Missing nested field declaration');
    expectedRanges.push([include, include.positionAt(declarationOffset + 'float4 '.length)]);
    const key = (uri, position) => [realpathSync(uri.fsPath), position.line, position.character].join(':');
    const expectedKeys = expectedRanges.map(([doc, position]) => key(doc.uri, position)).sort();

    const edit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
        shader.uri, fieldPosition(shader, nested, field, 1), renamed);
    assert.ok(edit, 'Expected a rename from a nested member of the function result');
    const byPath = new Map([shader, include].map(doc => [realpathSync(doc.uri.fsPath), doc]));
    const editKeys = edit.entries().flatMap(([uri, edits]) => {
        const doc = byPath.get(realpathSync(uri.fsPath));
        assert.ok(doc, uri.fsPath);
        return edits.map(change => {
            assert.equal(doc.getText(change.range), field);
            assert.equal(change.newText, renamed);
            return key(uri, change.range.start);
        });
    });
    assert.deepEqual(editKeys.sort(), expectedKeys);
    assert.ok(await vscode.workspace.applyEdit(edit));

    assert.equal(shader.getText(), originalShader.replace(nested, 'BuildPayload(2.0).inner.' + renamed));
    assert.equal(include.getText(), originalInclude.replace('float4 nestedTint;', 'float4 ' + renamed + ';')
        .replace('payload.inner.nestedTint =', 'payload.inner.' + renamed + ' ='));
    for (const doc of [shader, include]) {
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    console.log('ADA_CHECK overload return members, nested field completion, F12, hover, references and rename across Shader Passes');
};
