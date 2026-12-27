const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

function locate(doc, anchor) {
    const text = doc.getText();
    const offset = text.indexOf(anchor);
    assert.ok(offset >= 0, anchor);
    assert.equal(text.indexOf(anchor, offset + anchor.length), -1, 'Ambiguous anchor: ' + anchor);
    return offset;
}

async function provider(name, doc, caret, expected) {
    const deadline = Date.now() + 8000;
    let value;
    do {
        try {
            value = await vscode.commands.executeCommand(name, doc.uri, caret);
            if (expected(value)) return value;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled) throw new Error(name + ' ' + doc.fileName + ':' + (caret.line + 1), {cause: error});
        }
        await delay(100);
    } while (Date.now() < deadline);
    return value;
}

const expectedFirst = [
    'float Mix(float scalarTone, float strength)', 'float Mix(float2 vectorTone, float strength)'
];
const expectedSecond = ['float Mix(float2 otherTone, float strength)'];
const active = help => help?.signatures[help.activeSignature]?.label;

async function signatures(doc, caret, argument, labels, picked) {
    const result = await provider('vscode.executeSignatureHelpProvider', doc, caret,
        help => help?.signatures.length === labels.length && help.activeParameter === argument &&
            (!picked || active(help) === picked));
    assert.deepEqual(result?.signatures.map(item => item.label).sort(), labels, doc.fileName);
    assert.equal(result.activeParameter, argument);
    if (picked) assert.equal(active(result), picked);
    else assert.equal(result.activeSignature, 0, 'Retain stable candidate order with unknown argument evidence');
}

async function definition(doc, offset, header, declaration) {
    const caret = doc.positionAt(offset);
    const start = locate(header, declaration) + declaration.indexOf('Mix');
    const location = result => result?.length === 1 && result[0];
    const matches = result => Boolean(location(result) &&
        realpathSync(location(result).uri.fsPath) === realpathSync(header.uri.fsPath) &&
        header.offsetAt(location(result).range.start) === start &&
        header.getText(location(result).range) === 'Mix');
    const result = await provider('vscode.executeDefinitionProvider', doc, caret, matches);
    assert.ok(matches(result), declaration + ': ' + JSON.stringify(result));
}

async function partial(editor, call, labels, picked) {
    const doc = editor.document;
    const offset = locate(doc, call);
    const tail = '0.5f)';
    assert.ok(call.endsWith(tail));
    const editStart = offset + call.length - tail.length;
    const before = doc.getText();
    assert.equal(await editor.edit(builder =>
        builder.delete(new vscode.Range(doc.positionAt(editStart), doc.positionAt(editStart + tail.length)))), true);
    try {
        assert.equal(doc.isDirty, true);
        await signatures(doc, doc.positionAt(editStart), 1, labels, picked);
        assert.equal(doc.getText(), before.slice(0, editStart) + before.slice(editStart + tail.length));
    } finally {
        assert.equal(await editor.edit(builder => builder.insert(doc.positionAt(editStart), tail)), true);
    }
    assert.equal(doc.getText(), before);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, hlsl, unknown] = await Promise.all(
        ['QualifiedPrefix.shader', 'QualifiedPrefix.compute', 'QualifiedPrefix.hlsl', 'PrefixUnknown.hlsl'].map(open));
    const originals = [shader, compute, hlsl, unknown].map(doc => [doc, readFileSync(doc.uri.fsPath)]);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const calls = [
        ['First::Mix(localVector, 0.5f)', expectedFirst, expectedFirst[1]],
        ['First::Mix(localScalar, 0.5f)', expectedFirst, expectedFirst[0]],
        ['Second::Mix(localVector, 0.5f)', expectedSecond, expectedSecond[0]]
    ];
    for (const doc of [shader, compute]) {
        const editor = await vscode.window.showTextDocument(doc);
        for (const [expression, labels, picked] of calls) {
            const offset = locate(doc, expression);
            await signatures(doc, doc.positionAt(offset + expression.length - 1), 1, labels, picked);
            await definition(doc, offset + expression.indexOf('Mix') + 1, hlsl, picked);
            await partial(editor, expression, labels, picked);
        }
        assert.equal(await doc.save(), true);
    }

    const unknownEditor = await vscode.window.showTextDocument(unknown);
    await partial(unknownEditor, 'First::Mix(ExternalTone(), 0.5f)', expectedFirst);
    assert.equal(await unknown.save(), true);
    for (const [doc, bytes] of originals) {
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK complete qualified F12 and signature agreement, partial overload selection, and unknown fallback');
};
