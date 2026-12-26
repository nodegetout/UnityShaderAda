const assert = require('node:assert/strict');
const {realpathSync} = require('node:fs');
const vscode = require('vscode');

function fieldPosition(doc, expression, field, inside = 0) {
    const offset = doc.getText().indexOf(expression);
    assert.ok(offset >= 0, expression);
    const fieldOffset = expression.indexOf('.' + field) + 1;
    assert.ok(fieldOffset > 0, field);
    return doc.positionAt(offset + fieldOffset + inside);
}

const label = item => typeof item.label === 'string' ? item.label : item.label.label;

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const assets = vscode.Uri.joinPath(root, 'Assets');
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(assets, name));
    const doc = await open('Fields.shader');
    const include = await open('VertexFields.hlsl');
    const rejected = await open('Rejected.hlsl');
    await vscode.workspace.getConfiguration('editor').update(
        'wordBasedSuggestions', 'off', vscode.ConfigurationTarget.Workspace);
    const editor = await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    async function items(source, expression, field, inside = 0) {
        const results = await vscode.commands.executeCommand(
            'vscode.executeCompletionItemProvider', source.uri, fieldPosition(source, expression, field, inside));
        return results?.items ?? [];
    }
    async function locations(source, expression, field) {
        return (await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider', source.uri, fieldPosition(source, expression, field, field.length > 1 ? 1 : 0))) ?? [];
    }
    async function expectLabels(expression, field, expected) {
        const results = await items(doc, expression, field);
        assert.deepEqual(results.map(label).sort(), [...expected].sort(), expression);
    }

    async function expectIncludeField(expression, field, declaration) {
        const target = await locations(doc, expression, field);
        assert.equal(target.length, 1, expression);
        assert.equal(realpathSync(target[0].uri.fsPath), realpathSync(include.uri.fsPath), expression);
        assert.equal(include.getText(target[0].range), field);
        assert.match(include.lineAt(target[0].range.start.line).text, declaration);
    }

    const parameter = 'item.position.x';
    await expectLabels(parameter, 'position', ['position', 'texCoord']);
    const middle = await items(doc, parameter, 'position', 2);
    const replacement = middle.find(entry => label(entry) === 'position');
    assert.ok(replacement, 'Expected position completion at item.po|sition');
    const replaceRange = replacement.range?.replacing ?? replacement.range;
    assert.ok(replaceRange);
    assert.equal(doc.getText(replaceRange), 'position');
    assert.ok(replaceRange.start.isEqual(fieldPosition(doc, parameter, 'position')));
    assert.ok(replaceRange.end.isEqual(fieldPosition(doc, parameter, 'position', 'position'.length)));

    await expectIncludeField(parameter, 'position', /float3 position;/);
    const hovers = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider', doc.uri, fieldPosition(doc, parameter, 'position', 1));
    assert.match(hovers.flatMap(hover => hover.contents.map(content =>
        typeof content === 'string' ? content : content.value)).join('\n'), /\bfloat3\s+position\b/);

    await expectLabels('receiver.texCoord.x', 'texCoord', ['position', 'texCoord']);
    await expectLabels('receiver.sharedValue =', 'sharedValue', ['sharedValue', 'sharedWeight']);
    await expectLabels('receiver.position.x', 'position', ['position', 'texCoord']);
    await expectLabels('state.onlyFirst =', 'onlyFirst', ['onlyFirst']);
    await expectLabels('state.onlySecond =', 'onlySecond', ['onlySecond']);

    await expectLabels('container.inner.position =', 'position', ['position', 'texCoord']);
    await expectIncludeField('container.inner.position =', 'position', /float3 position;/);
    await expectIncludeField('container.inner.position =', 'inner', /IncludedData inner;/);
    await expectLabels('elements[0].position =', 'position', ['position', 'texCoord']);
    await expectIncludeField('elements[0].position =', 'position', /float3 position;/);
    await expectLabels('container.entries[1].texCoord =', 'texCoord', ['position', 'texCoord']);
    await expectIncludeField('container.entries[1].texCoord =', 'texCoord', /float2 texCoord;/);
    const nestedArrayHovers = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider', doc.uri, fieldPosition(doc, 'container.entries[1].texCoord =', 'texCoord', 1));
    assert.match(nestedArrayHovers.flatMap(hover => hover.contents.map(content =>
        typeof content === 'string' ? content : content.value)).join('\n'), /\bfloat2\s+texCoord\b/);
    await expectIncludeField('container.entries[1].texCoord =', 'entries', /IncludedData entries\[2\];/);

    for (const [source, expression, field] of [
        [doc, 'container.inner.position.x', 'x'],
        [rejected, 'grid.elements[0].onlyFirst', 'onlyFirst'],
        [rejected, 'holder.nested.onlyFirst', 'onlyFirst'],
        [rejected, 'arrayValues.onlyFirst', 'onlyFirst'],
        [rejected, 'duplicate.onlyFirst', 'onlyFirst']
    ]) {
        assert.deepEqual(await items(source, expression, field), [], expression);
        assert.deepEqual(await locations(source, expression, field), [], expression);
    }

    const variantExpression = 'variantItem.commonValue';
    const caret = fieldPosition(doc, variantExpression, 'commonValue');
    editor.selection = new vscode.Selection(caret, caret);
    const selectVariant = selection => vscode.commands.executeCommand('unityShaderAda.selectVariant', selection);
    assert.equal(await selectVariant({mode: 'default'}), true);
    await expectLabels(variantExpression, 'commonValue', ['commonValue', 'defaultOnly']);

    const groupId = JSON.stringify(['multi_compile_local', ['MEMBER_FEATURE'], true]);
    assert.equal(await selectVariant({groupId, keyword: 'MEMBER_FEATURE'}), true);
    await expectLabels(variantExpression, 'commonValue', ['commonValue', 'featureOnly']);
    await expectLabels('state.onlySecond =', 'onlySecond', ['onlySecond']);

    assert.equal(doc.isDirty, false);
    console.log('ADA_CHECK HLSL member completion, field range, include definition/hover, chained fields, array elements, shadowing and Pass isolation');
};
