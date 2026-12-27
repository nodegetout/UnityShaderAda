const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const kind = 'refactor.rewrite.signature';
const title = "Change parameter 'amount' type to 'float'";
const oldSignature = 'float MigrateEnergy(int amount)';
const sourceChanges = new Map([
    ['ChangeParameterType.shader', [
        ['MigrateEnergy(int(3))', 'MigrateEnergy((float)(int(3)))'],
        ['MigrateEnergy(int(5))', 'MigrateEnergy((float)(int(5)))'],
    ]],
    ['ChangeParameterType.compute', [
        ['MigrateEnergy(int(7))', 'MigrateEnergy((float)(int(7)))'],
    ]],
    ['ParameterPrototype.hlsl', [
        ['float MigrateEnergy(int amount);', 'float MigrateEnergy(float amount);'],
    ]],
    ['ParameterDefinition.hlsl', [
        ['float MigrateEnergy(int amount)\n{', 'float MigrateEnergy(float convertedAmount)\n{ int amount = (int)convertedAmount;'],
    ]],
]);

async function actions(doc, anchor, selected, expectedTitle) {
    await vscode.window.showTextDocument(doc);
    const offset = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(selected);
    assert.ok(offset >= 0 && inner >= 0, anchor);
    const caret = doc.positionAt(offset + inner + 1);
    const range = new vscode.Range(caret, caret);
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        let offered;
        try {
            offered = (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', doc.uri, range, kind)) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline) {
                throw new Error('Change Parameter Type canceled at ' + doc.fileName + ' [' + anchor + ']', {cause: error});
            }
        }
        if (offered?.some(action => action.title === expectedTitle && action.edit)) return offered;
        if (attempt >= 4 || Date.now() >= deadline) {
            assert.fail('Expected ' + expectedTitle + ' at ' + doc.fileName + ' [' + anchor + ']; offered: ' +
                (offered ?? []).map(action => action.title).join(', '));
        }
        await delay(125 * attempt);
    }
}

async function migrate(doc, anchor, selected) {
    const action = (await actions(doc, anchor, selected, title)).find(item => item.title === title && item.edit);
    assert.equal(action.kind?.value, kind);
    return action.edit;
}

function normalized(edit) {
    return edit.entries().flatMap(([uri, changes]) => changes.map(change => JSON.stringify([
        realpathSync(uri.fsPath), change.range.start.line, change.range.start.character,
        change.range.end.line, change.range.end.character, change.newText,
    ]))).sort();
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [shader, compute, prototype, definition, collision] = await Promise.all(
        [...sourceChanges.keys(), 'ParameterTypeCollision.shader'].map(open));
    const docs = [shader, compute, prototype, definition];
    const original = docs.map(doc => doc.getText());

    const fromPrototype = await migrate(prototype, oldSignature + ';', 'amount');
    const fromDefinition = await migrate(definition, oldSignature + '\n{', 'amount');
    const fromCall = await migrate(shader, 'MigrateEnergy(int(3))', 'int(3)');
    assert.deepEqual(normalized(fromPrototype), normalized(fromDefinition));
    assert.deepEqual(normalized(fromDefinition), normalized(fromCall));
    assert.deepEqual(fromCall.entries().map(([uri]) => realpathSync(uri.fsPath)).sort(),
        docs.map(doc => realpathSync(doc.uri.fsPath)).sort());
    assert.ok(await vscode.workspace.applyEdit(fromCall), 'Could not apply generated MigrateEnergy edit');

    for (const [index, [name, replacements]] of [...sourceChanges.entries()].entries()) {
        const doc = docs[index];
        let expected = original[index];
        for (const [before, after] of replacements) {
            assert.ok(expected.includes(before) && expected.indexOf(before) === expected.lastIndexOf(before),
                'Expected one edit anchor in ' + name + ': ' + before);
            expected = expected.replace(before, after);
        }
        assert.equal(doc.getText(), expected, name);
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), expected, name);
    }

    // The same cursor must offer uint before absence of the colliding float action is meaningful.
    const usable = "Change parameter 'amount' type to 'uint'";
    const unsafe = await actions(collision, 'float Collision(int amount)', 'amount', usable);
    assert.ok(!unsafe.some(item => item.title === title && item.edit), 'An existing float overload must block this migration');
    assert.equal(collision.isDirty, false);
    console.log('ADA_CHECK HLSL parameter-type migration from prototype, definition and call, preserving overloads and original integer body');
};
