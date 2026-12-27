const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const kind = 'refactor.rewrite.signature';
const title = "Change return type of 'ReturnEnergy' to 'float'";
const oldSignature = 'int ReturnEnergy(int amount)';
const signature = [oldSignature, 'float ReturnEnergy(int amount)'];
const scalarCalls = [
    ['ReturnEnergy(int(1))', '((int)(ReturnEnergy(int(1))))'],
    ['ReturnEnergy(int(-2))', '((int)(ReturnEnergy(int(-2))))'],
];
const sourceChanges = new Map([
    ['ChangeReturnType.shader', scalarCalls],
    ['ChangeReturnType.compute', scalarCalls],
    ['ReturnPrototype.hlsl', [signature]],
    ['ReturnDefinition.hlsl', [
        signature,
        ['return float(amount) + 0.75f;', 'return (float)(int)(float(amount) + 0.75f);'],
        ['return float(-amount) + 0.5f;', 'return (float)(int)(float(-amount) + 0.5f);'],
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
                throw new Error('Change Return Type canceled at ' + doc.fileName + ' [' + anchor + ']', {cause: error});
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
    const [shader, compute, prototype, definition] = await Promise.all([...sourceChanges.keys()].map(open));
    const docs = [shader, compute, prototype, definition];
    const original = docs.map(doc => doc.getText());

    const fromType = await migrate(prototype, oldSignature + ';', 'int');
    const fromPrototypeName = await migrate(prototype, oldSignature + ';', 'ReturnEnergy');
    const fromDefinitionName = await migrate(definition, oldSignature + '\n{', 'ReturnEnergy');
    const fromCallName = await migrate(shader, 'ReturnEnergy(int(1))', 'ReturnEnergy');
    for (const edit of [fromPrototypeName, fromDefinitionName, fromCallName])
        assert.deepEqual(normalized(edit), normalized(fromType));
    assert.deepEqual(fromCallName.entries().map(([uri]) => realpathSync(uri.fsPath)).sort(),
        docs.map(doc => realpathSync(doc.uri.fsPath)).sort());
    assert.ok(await vscode.workspace.applyEdit(fromCallName), 'Could not apply generated ReturnEnergy edit');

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

    console.log('ADA_CHECK HLSL return type migration from return token, prototype, definition and bound call, preserving neighboring overloads');
};
