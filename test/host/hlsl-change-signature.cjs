const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const kind = 'refactor.rewrite.signature';
const rightTitle = "Move parameter 'amount' right";
const leftTitle = "Move parameter 'amount' left";
const originalSignature = 'float CombineSignature(float amount, float2 tint)';
const movedSignature = 'float CombineSignature(float2 tint, float amount)';
const shaderCall = 'CombineSignature(float(0.25f) /* amount */, float2(0.125f, 0.25f))';
const movedShaderCall = 'CombineSignature(float2(0.125f, 0.25f), float(0.25f) /* amount */)';
const computeCall = 'CombineSignature(float(0.25f), float2(0.125f, 0.25f))';
const movedComputeCall = 'CombineSignature(float2(0.125f, 0.25f), float(0.25f))';

async function actions(doc, anchor, selection) {
    const offset = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(selection);
    assert.ok(offset >= 0 && inner >= 0, anchor);
    const caret = doc.positionAt(offset + inner + 1);
    const range = new vscode.Range(caret, caret);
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
            if (attempt >= maxAttempts || Date.now() >= deadline) {
                throw new Error('Change Signature code-action request repeatedly canceled at ' +
                    doc.fileName + ' [' + anchor + '] after ' + attempt + ' attempts', {cause: error});
            }
            await delay(125 * attempt);
        }
    }
}

async function apply(edit, phase) {
    let result;
    try {
        result = await vscode.workspace.applyEdit(edit);
    } catch (error) {
        throw new Error('CombineSignature WorkspaceEdit failed during ' + phase, {cause: error});
    }
    assert.ok(result, 'CombineSignature WorkspaceEdit was rejected during ' + phase);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [shader, compute, prototype, definition, controls, entry] = await Promise.all([
        'ChangeSignature.shader', 'ChangeSignature.compute', 'SignaturePrototype.hlsl', 'SignatureDefinition.hlsl',
        'SignatureControls.hlsl', 'SignatureEntry.shader',
    ].map(open));
    const documents = [shader, compute, prototype, definition];
    const originals = documents.map(doc => doc.getText());
    const moved = [
        originals[0].replace(shaderCall, movedShaderCall),
        originals[1].replace(computeCall, movedComputeCall),
        originals[2].replace(originalSignature, movedSignature),
        originals[3].replace(originalSignature, movedSignature),
    ];
    const keys = documents.map(doc => realpathSync(doc.uri.fsPath)).sort();
    moved.forEach((text, index) => assert.notEqual(text, originals[index], documents[index].fileName));

    async function move(doc, anchor, selected, expectedTitle) {
        await vscode.window.showTextDocument(doc);
        const action = (await actions(doc, anchor, selected)).find(item => item.title === expectedTitle);
        assert.ok(action?.edit, expectedTitle + ' at ' + anchor);
        assert.equal(action.kind.value, kind);
        assert.deepEqual(action.edit.entries().map(([uri]) => realpathSync(uri.fsPath)).sort(), keys);
        return action.edit;
    }

    await vscode.window.showTextDocument(prototype);
    await move(prototype, originalSignature, 'amount', rightTitle);
    await move(definition, originalSignature, 'amount', rightTitle);
    await vscode.window.showTextDocument(shader);
    const fromUse = await move(shader, shaderCall, 'float(0.25f)', rightTitle);
    await apply(fromUse, 'initial rightward move from the shader call');
    assert.deepEqual(documents.map(doc => doc.getText()), moved);

    const back = await move(prototype, movedSignature, 'amount', leftTitle);
    await apply(back, 'inverse leftward move from the prototype');
    assert.deepEqual(documents.map(doc => doc.getText()), originals, 'Moving back should restore exact source bytes');

    const finalMove = await move(definition, originalSignature, 'amount', rightTitle);
    await apply(finalMove, 'final rightward move from the definition');
    for (const [index, doc] of documents.entries()) {
        assert.equal(doc.getText(), moved[index], doc.fileName);
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), moved[index]);
    }

    await vscode.window.showTextDocument(controls);
    for (const anchor of [
        'MoveCall(float amount, uint slot)',
        'MoveIncrement(float amount, uint slot)',
        'MoveDefault(float amount, uint slot = 1u)',
        'MoveClash(float amount, uint slot)',
        'MoveDynamic(float amount, uint slot)',
    ]) {
        const rejected = await actions(controls, anchor, 'amount');
        assert.ok(!rejected.some(item => item.title === rightTitle && item.edit), 'Unsafe move offered for ' + anchor);
    }

    await vscode.window.showTextDocument(entry);
    const entryActions = await actions(entry, 'Entry(float4 position : POSITION, uint instance : SV_InstanceID)', 'position');
    assert.ok(!entryActions.some(item => item.title === "Move parameter 'position' right" && item.edit),
        'A pragma entry signature must not offer this move');
    assert.equal(controls.isDirty, false);
    assert.equal(entry.isDirty, false);
    console.log('ADA_CHECK HLSL parameter move from declaration and use across four files, inverse edit, safety refusals and saved native fixture');
};
