const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

function offsetOf(doc, anchor) {
    const source = doc.getText();
    const offset = source.indexOf(anchor);
    assert.ok(offset >= 0, anchor);
    assert.equal(source.indexOf(anchor, offset + anchor.length), -1, 'Ambiguous anchor: ' + anchor);
    return offset;
}

async function signature(doc, caret, description, accept) {
    const deadline = Date.now() + 8000;
    let result;
    do {
        try {
            result = await vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', doc.uri, caret);
            if (result && accept(result)) return result;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled) throw new Error(description, {cause: error});
        }
        await delay(80);
    } while (Date.now() < deadline);
    assert.fail(description + ': ' + JSON.stringify(result));
}

const active = result => result.signatures[result.activeSignature];
const startsWithParameter = (result, typeAndName) => active(result)?.label.includes('(' + typeAndName);

async function exact(doc, call, typeAndName, wanted = 3) {
    const position = doc.positionAt(offsetOf(doc, call) + call.length - 1);
    const result = await signature(doc, position, call, help => startsWithParameter(help, typeAndName));
    assert.equal(result.signatures.length, wanted);
    assert.equal(result.activeParameter, 0);
    return active(result);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, header, ambiguous] = await Promise.all(
        ['OverloadSignature.shader', 'OverloadSignature.compute', 'OverloadSignatures.hlsl', 'OverloadAmbiguous.hlsl'].map(open));
    const originals = [shader, compute, header, ambiguous].map(doc => [doc, readFileSync(doc.uri.fsPath)]);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    await vscode.window.showTextDocument(shader);
    const unsigned = 'SelectTone(1u)';
    const unsignedAt = shader.positionAt(offsetOf(shader, unsigned) + unsigned.length - 1);
    const automatic = await signature(shader, unsignedAt, 'Automatic API unsigned overload fallback',
        result => result.signatures.length === 3);
    assert.equal(automatic.activeSignature, 0);
    assert.deepEqual(automatic.signatures.map(item => item.label).sort(), [
        'float SelectTone(float scalarTone)', 'float SelectTone(float2 vectorTone)', 'float SelectTone(uint laneTone)'
    ]);

    // Both Passes include UnityCG, whose legacy API branches can redefine uint while the API is unknown.
    for (const anchor of [unsigned, 'SelectWithDefault(1.0f)']) {
        const position = shader.positionAt(offsetOf(shader, anchor));
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi: 'metal'}, {
            uri: shader.uri.toString(), position, version: shader.version
        }), true);
    }

    for (const doc of [shader, compute]) {
        await vscode.window.showTextDocument(doc);
        for (const [call, parameter] of [
            ['SelectTone(float2(1, 2))', 'float2 vectorTone'],
            ['SelectTone(1.0f)', 'float scalarTone'],
            ['SelectTone(1u)', 'uint laneTone']
        ]) {
            const selected = await exact(doc, call, parameter);
            assert.equal(typeof selected.documentation, 'string', call);
            assert.ok(selected.documentation.trim(), call);
            assert.equal(typeof selected.parameters[0].documentation, 'string', call);
            assert.ok(selected.parameters[0].documentation.trim(), call);
        }
        const chosen = await exact(doc, 'SelectWithDefault(1.0f)', 'float value', 2);
        assert.ok(chosen.label.includes('bias'));
        const chosenVector = await exact(doc, 'SelectWithDefault(float2(1, 2))', 'float2 vectorValue', 2);
        assert.ok(chosenVector.label.includes('bias'));
    }

    const editor = await vscode.window.showTextDocument(shader);
    const full = 'SelectPartial(float2(1, 2), 0.5f)';
    const callOffset = offsetOf(shader, full);
    const tailOffset = callOffset + full.indexOf('0.5f');
    const originalRange = new vscode.Range(shader.positionAt(tailOffset), shader.positionAt(callOffset + full.length));
    try {
        assert.equal(await editor.edit(builder => builder.delete(originalRange)), true);
        const caret = shader.positionAt(tailOffset);
        const result = await signature(shader, caret, 'SelectPartial after first argument and comma',
            help => help.activeParameter === 1 && startsWithParameter(help, 'float2 vectorTone'));
        assert.equal(result.signatures.length, 2);
        assert.ok(active(result).parameters[1].documentation?.trim());
        assert.deepEqual(readFileSync(shader.uri.fsPath), originals[0][1]);
    } finally {
        if (shader.isDirty) {
            assert.equal(await editor.edit(builder => builder.insert(shader.positionAt(tailOffset), '0.5f)')), true);
            assert.equal(await shader.save(), true);
        }
    }

    await vscode.window.showTextDocument(ambiguous);
    const unclearCall = 'KeepCandidates(ExternalInput())';
    const position = ambiguous.positionAt(offsetOf(ambiguous, unclearCall) + unclearCall.length - 1);
    const help = await signature(ambiguous, position, unclearCall, result => result.signatures.length === 2);
    assert.deepEqual(help.signatures.map(item => item.label).sort(), [
        'float KeepCandidates(float2 vectorInput)', 'float KeepCandidates(uint integerInput)'
    ]);
    assert.equal(help.activeParameter, 0);
    for (const [doc, bytes] of originals) {
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK exact HLSL overload selection, partial argument evidence, default tail, and retained documentation');
};
