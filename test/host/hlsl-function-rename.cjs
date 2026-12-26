const assert = require('node:assert/strict');
const {copyFileSync, mkdirSync, readFileSync} = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const names = ['ScalarConsumer.shader', 'VectorConsumer.shader', 'IndependentConsumer.shader', 'Geometry/Color.hlsl', 'Geometry/Bridge.hlsl'];
    const docs = await Promise.all(names.map(name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name))));
    const [scalar, vector, independent, color, bridge] = docs;
    const initial = docs.map(doc => doc.getText());
    await vscode.window.showTextDocument(scalar);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const at = (doc, anchor, name = 'ShadeResult') => {
        const start = doc.getText().indexOf(anchor);
        assert.ok(start >= 0 && anchor.includes(name), anchor);
        return doc.positionAt(start + anchor.indexOf(name) + 1);
    };
    const definition = async (doc, pos) => {
        const [value] = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, pos);
        return value;
    };
    const rename = (doc, pos, name) => vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', doc.uri, pos, name);
    async function reject(pos, newName, message) {
        try {
            const edit = await rename(scalar, pos, newName);
            assert.ok(!edit || !edit.entries().length, message);
        } catch (error) {
            if (error.code === 'ERR_ASSERTION') throw error;
            assert.match(String(error), /[Rr]ename|HLSL/);
        }
    }

    const scalarCall = at(scalar, 'ShadeResult(1.0)');
    const scalarTarget = await definition(scalar, scalarCall);
    assert.equal(scalarTarget?.uri.fsPath, color.uri.fsPath);
    assert.match(color.lineAt(scalarTarget.range.start.line).text, /ShadeResult\(float value\)/);
    const vectorTarget = await definition(bridge, at(bridge, 'ShadeResult(float4(0.0'));
    assert.equal(vectorTarget?.uri.fsPath, color.uri.fsPath);
    assert.match(color.lineAt(vectorTarget.range.start.line).text, /ShadeResult\(float4 color\)/);
    const independentTarget = await definition(independent, at(independent, 'ShadeResult(1.0)'));
    assert.equal(independentTarget?.uri.fsPath, independent.uri.fsPath);

    const references = await vscode.commands.executeCommand('vscode.executeReferenceProvider', scalar.uri, scalarCall);
    assert.equal(references.length, 3);
    assert.deepEqual(references.map(item => item.uri.fsPath).sort(), [color.uri.fsPath, color.uri.fsPath, scalar.uri.fsPath].sort());
    const prepared = await vscode.commands.executeCommand('vscode.prepareRename', scalar.uri, scalarCall);
    assert.equal(prepared.placeholder, 'ShadeResult');
    await reject(scalarCall, 'ScalarBridge', 'Target spelling already in this compilation');

    const ambiguous = vscode.Uri.joinPath(root, 'Assets', 'Ambiguous.compute');
    await vscode.workspace.fs.writeFile(ambiguous, Buffer.from('#include "Geometry/Color.hlsl"\nfloat4 Wrapper(float arg) { return ShadeResult(arg); }\n'));
    await reject(scalarCall, 'ShadeScalar', 'Unknown argument must prevent partial edits to an overload');
    await vscode.workspace.fs.delete(ambiguous);

    const edit = await rename(scalar, scalarCall, 'ShadeScalar');
    assert.ok(edit);
    assert.deepEqual(edit.entries().map(([uri, edits]) => [uri.fsPath, edits.length]).sort(),
        [[color.uri.fsPath, 2], [scalar.uri.fsPath, 1]].sort());
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.match(scalar.getText(), /ShadeScalar\(1\.0\)/);
    assert.match(color.getText(), /ShadeScalar\(float value\)/);
    assert.match(color.getText(), /return ShadeScalar\(1\.0\)/);
    assert.match(color.getText(), /ShadeResult\(float4 color\)/);
    const fragment = at(scalar, '#pragma fragment Frag', 'Frag');
    const entry = await rename(scalar, fragment, 'RenamedFragment');
    assert.equal(entry.entries()[0][1].length, 2);
    assert.ok(await vscode.workspace.applyEdit(entry));
    assert.match(scalar.getText(), /#pragma fragment RenamedFragment/);
    assert.match(scalar.getText(), /float4 RenamedFragment\(/);
    assert.deepEqual([vector.getText(), independent.getText(), bridge.getText()], [initial[1], initial[2], initial[4]]);
    assert.deepEqual(docs.map(doc => readFileSync(doc.uri.fsPath, 'utf8')), initial);

    const output = process.env.ADA_HLSL_FUNCTION_RESULT;
    if (output) {
        for (const doc of [scalar, color]) assert.ok(await doc.save());
        for (const [index, doc] of docs.entries()) {
            const target = path.join(output, names[index]);
            mkdirSync(path.dirname(target), {recursive: true});
            copyFileSync(doc.uri.fsPath, target);
        }
    }
    console.log('ADA_CHECK HLSL function references and rename follow include visibility, overload types and fragment entry bindings.');
};
