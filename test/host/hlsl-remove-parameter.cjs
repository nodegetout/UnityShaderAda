const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const kind = 'refactor.rewrite.signature';
const title = "Remove unused parameter 'spare'";
const declared = 'float AdjustEnergy(float value, float spare = 0.25f);';
const defined = 'float AdjustEnergy(float value, float spare)';
const call = 'AdjustEnergy(float(0.75f), float(0.25f) /* spare */)';
const newSignature = 'float AdjustEnergy(float value)';
const newCall = 'AdjustEnergy(float(0.75f))';

async function actions(doc, anchor, selected) {
    const offset = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(selected);
    assert.ok(offset >= 0 && inner >= 0, anchor);
    const position = doc.positionAt(offset + inner + 1);
    const range = new vscode.Range(position, position);
    const maxAttempts = 4;
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', doc.uri, range, kind)) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= maxAttempts || Date.now() >= deadline)
                throw new Error('Remove Parameter canceled at ' + doc.fileName + ' [' + anchor + ']', {cause: error});
            await delay(125 * attempt);
        }
    }
}

async function remove(doc, anchor, selected) {
    await vscode.window.showTextDocument(doc);
    const action = (await actions(doc, anchor, selected)).find(candidate => candidate.title === title);
    assert.ok(action?.edit, 'Expected removal action at ' + anchor);
    assert.equal(action.kind.value, kind);
    return action.edit;
}

function normalized(edit) {
    return edit.entries().flatMap(([uri, changes]) => changes.map(change => JSON.stringify([
        realpathSync(uri.fsPath), change.range.start.line, change.range.start.character,
        change.range.end.line, change.range.end.character, change.newText,
    ]))).sort();
}

async function apply(edit, name) {
    let result;
    try {
        result = await vscode.workspace.applyEdit(edit);
    } catch (error) {
        throw new Error('Unable to apply Remove Parameter for ' + name, {cause: error});
    }
    assert.ok(result, 'Rejected Remove Parameter edit for ' + name);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [shader, compute, prototype, definition, controls, controlShader] = await Promise.all([
        'RemoveParameter.shader', 'RemoveParameter.compute', 'ParameterPrototype.hlsl', 'ParameterDefinition.hlsl',
        'ParameterControls.hlsl', 'ParameterControls.shader',
    ].map(open));
    const originals = new Map([shader, prototype, definition, compute].map(doc => [doc, doc.getText()]));
    const computeBytes = readFileSync(compute.uri.fsPath);

    const fromDeclaration = await remove(prototype, declared, 'spare');
    const fromDefinition = await remove(definition, defined, 'spare');
    const fromArgument = await remove(shader, call, 'float(0.25f)');
    assert.deepEqual(normalized(fromDefinition), normalized(fromDeclaration));
    assert.deepEqual(normalized(fromArgument), normalized(fromDeclaration));
    assert.deepEqual(fromArgument.entries().map(([uri]) => realpathSync(uri.fsPath)).sort(),
        [shader, prototype, definition].map(doc => realpathSync(doc.uri.fsPath)).sort());

    await apply(fromArgument, 'AdjustEnergy');
    const expected = [
        [shader, originals.get(shader).replace(call, newCall)],
        [prototype, originals.get(prototype).replace(declared, newSignature + ';')],
        [definition, originals.get(definition).replace(defined, newSignature)],
    ];
    for (const [doc, text] of expected) {
        assert.notEqual(text, originals.get(doc), doc.fileName);
        assert.equal(doc.getText(), text, doc.fileName);
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), text);
    }
    assert.equal(compute.getText(), originals.get(compute));
    assert.equal(compute.isDirty, false);
    assert.deepEqual(readFileSync(compute.uri.fsPath), computeBytes);

    await vscode.window.showTextDocument(controls);
    for (const anchor of [
        'RefuseUsed(float value, float spare)',
        'RefuseOut(float value, out float spare)',
        'RefuseEffect(float value, float spare)',
        'RefuseMacro(float value, float spare)',
        'RefuseCollision(float value, float spare)',
        'RefuseCapture(float value, float spare)',
    ]) {
        const rejected = await actions(controls, anchor, 'spare');
        assert.ok(!rejected.some(action => action.title === title && action.edit), 'Unsafe removal offered at ' + anchor);
    }

    const originalSingle = controlShader.getText();
    const single = await remove(controlShader, 'float Single(float spare)', 'spare');
    await apply(single, 'Single');
    assert.equal(controlShader.getText(), originalSingle.replace('Single(float spare)', 'Single()').replace('Single(1.0f)', 'Single()'));
    assert.equal(controls.isDirty, false);
    console.log('ADA_CHECK unused-parameter removal from prototype, definition and argument, default omission, only parameter and safety refusals');
};
