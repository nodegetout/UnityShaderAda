const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const vscode = require('vscode');

const oldName = 'tint';
const newName = 'surfaceTint';

function fieldRange(doc, anchor) {
    const start = doc.getText().indexOf(anchor);
    const field = anchor.indexOf(oldName);
    assert.ok(start >= 0 && field >= 0, anchor);
    return new vscode.Range(doc.positionAt(start + field), doc.positionAt(start + field + oldName.length));
}

function key(uri, range) {
    return [realpathSync(uri.fsPath), range.start.line, range.start.character, range.end.line, range.end.character].join(':');
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const include = await open('SharedFields.hlsl');
    const first = await open('FieldRefactorA.shader');
    const second = await open('FieldRefactorB.shader');
    await vscode.window.showTextDocument(first);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const expected = new Map([
        [include, ['float4 tint : TEXCOORD0;', 'return input.tint;']],
        [first, ['direct.tint =', 'return direct.tint +', 'container.entries[1].tint =', 'return container.entries[1].tint;']],
        [second, ['values[0].tint =', 'return values[0].tint *']]
    ].map(([doc, anchors]) => [doc, anchors.map(anchor => fieldRange(doc, anchor))]));
    const expectedKeys = [...expected].flatMap(([doc, ranges]) => ranges.map(range => key(doc.uri, range))).sort();
    const initial = new Map([...expected.keys()].map(doc => [doc, doc.getText()]));
    const declaration = expected.get(include)[0];
    const consumer = expected.get(first)[3];
    const rename = (doc, range, name) => vscode.commands.executeCommand(
        'vscode.executeDocumentRenameProvider', doc.uri, range.start.translate(0, 1), name);

    async function referenceKeys(doc, range) {
        const hits = await vscode.commands.executeCommand(
            'vscode.executeReferenceProvider', doc.uri, range.start.translate(0, 1));
        return hits.map(item => key(item.uri, item.range)).sort();
    }

    for (const [doc, range] of [[include, declaration], [first, consumer]]) {
        const prepared = await vscode.commands.executeCommand(
            'vscode.prepareRename', doc.uri, range.start.translate(0, 1));
        assert.ok(prepared, doc.fileName);
        assert.ok(prepared.range.isEqual(range), doc.fileName);
        assert.equal(prepared.placeholder, oldName);
        assert.deepEqual(await referenceKeys(doc, range), expectedKeys);
    }

    const definition = await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider', first.uri, consumer.start.translate(0, 1));
    assert.deepEqual(definition.map(item => key(item.uri, item.range)), [key(include.uri, declaration)]);

    try {
        const rejected = await rename(first, consumer, 'secondaryTint');
        assert.ok(!rejected || !rejected.entries().length, 'Existing field name produced rename edits');
    } catch (error) {
        if (error.code === 'ERR_ASSERTION') throw error;
        assert.match(String(error), /field|member|rename|secondaryTint/i);
    }
    for (const [doc, text] of initial) {
        assert.equal(doc.getText(), text);
        assert.equal(doc.isDirty, false);
    }

    const editKeys = edit => edit.entries().flatMap(([uri, changes]) => changes.map(change => {
        assert.equal(change.newText, newName);
        return key(uri, change.range);
    })).sort();
    const declarationEdit = await rename(include, declaration, newName);
    assert.ok(declarationEdit, 'Missing rename from the shared field declaration');
    assert.deepEqual(editKeys(declarationEdit), expectedKeys);
    const consumerEdit = await rename(first, consumer, newName);
    assert.ok(consumerEdit, 'Missing rename from a nested array access');
    assert.deepEqual(editKeys(consumerEdit), expectedKeys);
    assert.ok(await vscode.workspace.applyEdit(consumerEdit));

    for (const [doc, ranges] of expected) {
        let text = initial.get(doc);
        for (const range of [...ranges].sort((a, b) => b.start.compareTo(a.start))) {
            // Captured ranges are single-line and remain valid when replacing from the end.
            const lines = text.split('\n');
            const line = lines[range.start.line];
            lines[range.start.line] = line.slice(0, range.start.character) +
                newName + line.slice(range.end.character);
            text = lines.join('\n');
        }
        assert.equal(doc.getText(), text, doc.fileName);
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), text, doc.fileName);
    }
    assert.match(include.getText(), /float4 surfaceTint : TEXCOORD0; \/\/ tint remains/);
    assert.match(include.getText(), /float4 tint : COLOR0;/);
    assert.match(first.getText(), /unrelated\.tint; \/\/ direct\.tint/);
    console.log('ADA_CHECK HLSL field references and rename across a shared include, two shaders, three passes and array accesses');
};
