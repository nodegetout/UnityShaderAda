const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [lookup, consumer, shader] = await Promise.all([
        open('ShaderLookup.cs'), open('Consumer.shader'), open('NameSource.shader')
    ]);
    await vscode.window.showTextDocument(shader);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    function at(document, substring, advance = 1) {
        const offset = document.getText().indexOf(substring);
        assert.ok(offset >= 0, substring);
        return document.positionAt(offset + advance);
    }

    const name = 'Hidden/UnityShaderAda/NameSource';
    const other = 'Hidden/UnityShaderAda/NameConsumer';
    const refs = await vscode.commands.executeCommand('vscode.executeReferenceProvider', shader.uri, at(shader, name));
    assert.equal(refs.length, 4);
    assert.equal(refs.filter(reference => reference.uri.fsPath === shader.uri.fsPath).length, 1);
    assert.equal(refs.filter(reference => reference.uri.fsPath === consumer.uri.fsPath).length, 2);
    assert.equal(refs.filter(reference => reference.uri.fsPath === lookup.uri.fsPath).length, 1);

    async function rename(from, position, replacement) {
        const changes = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', from.uri, position, replacement);
        assert.ok(changes, replacement);
        assert.ok(await vscode.workspace.applyEdit(changes));
    }

    let collision;
    try {
        collision = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', lookup.uri, at(lookup, name), other);
    } catch (error) {
        assert.match(String(error), /already exists|rename|Rename/);
    }
    assert.ok(!collision, 'An existing Shader name must not produce edits');
    assert.ok(!lookup.isDirty && !consumer.isDirty && !shader.isDirty);
    const newName = 'Hidden/UnityShaderAda/NameSourceRenamed';
    await rename(lookup, at(lookup, name), newName);
    assert.ok(shader.getText().includes('Shader "' + newName + '"'));
    assert.ok(lookup.getText().includes('Shader.Find("' + newName + '")'));
    assert.ok(consumer.getText().includes('Fallback "' + newName + '"'));
    assert.ok(consumer.getText().includes('UsePass "' + newName + '/FORWARD"'));
    assert.ok(consumer.getText().includes('Shader "' + other + '"'));

    const passRef = newName + '/FORWARD';
    await rename(consumer, at(consumer, passRef, newName.length + 2), 'DepthOnly');
    assert.ok(shader.getText().includes('Name "DepthOnly"'));
    assert.ok(consumer.getText().includes('UsePass "' + newName + '/DEPTHONLY"'));
    assert.ok(consumer.getText().includes('Fallback "' + newName + '"'));
    assert.ok(lookup.getText().includes('Shader.Find("' + newName + '")'));

    assert.ok(lookup.isDirty && consumer.isDirty && shader.isDirty);
    if (process.env.ADA_REFACTOR_UNITY) {
        for (const document of [lookup, consumer, shader]) assert.ok(await document.save());
    }
    console.log('ADA_CHECK cross-language references, Shader.Find rename, and uppercase UsePass edits');
};
