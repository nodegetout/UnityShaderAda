const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const vscode = require('vscode');

const field = 'tone';
const renamed = 'renamedTone';
const label = item => typeof item.label === 'string' ? item.label : item.label.label;
const nameOffset = (doc, anchor) => {
    const start = doc.getText().indexOf(anchor);
    const relative = anchor.lastIndexOf(field);
    assert.ok(start >= 0 && relative >= 0, anchor);
    return start + relative;
};
const key = (uri, position) => [realpathSync(uri.fsPath), position.line, position.character].join(':');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('MethodFields.shader');
    const include = await open('MethodFields.hlsl');
    await vscode.workspace.getConfiguration('editor').update(
        'wordBasedSuggestions', 'off', vscode.ConfigurationTarget.Workspace);
    await vscode.window.showTextDocument(include);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const originalInclude = include.getText();
    const originalShader = shader.getText();
    const declaration = nameOffset(include, 'float tone;');
    const methodUses = ['return tone * scale + weight;', 'float baseTone = tone;', 'return baseTone + tone;']
        .map(anchor => nameOffset(include, anchor));
    const parameterDeclaration = nameOffset(include, 'Shadow(float tone)');
    const parameterUse = nameOffset(include, 'return tone + weight;');
    const localDeclaration = nameOffset(include, 'float tone = scale;');
    const localUse = nameOffset(include, 'baseTone += tone;');
    const explicitUses = Array.from(originalShader.matchAll(/\bpayload\.(tone)\b/g), match =>
        match.index + 'payload.'.length);
    assert.equal(explicitUses.length, 4, 'Expected two explicit accesses per Pass');

    function positionsFor(doc, offsets) {
        return offsets.map(offset => key(doc.uri, doc.positionAt(offset)));
    }
    const fieldKeys = [
        ...positionsFor(include, [declaration, ...methodUses]),
        ...positionsFor(shader, explicitUses),
    ].sort();

    async function complete(offset) {
        const result = await vscode.commands.executeCommand(
            'vscode.executeCompletionItemProvider', include.uri, include.positionAt(offset));
        return result?.items ?? [];
    }
    async function locations(command, doc, offset) {
        const results = await vscode.commands.executeCommand(command, doc.uri, doc.positionAt(offset + 1));
        return (results ?? []).map(item => key(item.uri, item.range.start)).sort();
    }

    const implicit = await complete(methodUses[0]);
    for (const name of ['tone', 'weight']) {
        const item = implicit.filter(candidate => label(candidate) === name);
        assert.equal(item.length, 1, 'Expected one implicit member completion for ' + name);
        assert.equal(item[0].kind, vscode.CompletionItemKind.Field);
    }
    for (const offset of [parameterUse, localUse]) {
        const scope = await complete(offset);
        const shadows = scope.filter(item => label(item) === field);
        assert.equal(shadows.length, 1, 'Expected the shadowing declaration to supply one completion');
        assert.notEqual(shadows[0].kind, vscode.CompletionItemKind.Field);
        assert.ok(scope.some(item => label(item) === 'weight' && item.kind === vscode.CompletionItemKind.Field));
    }

    assert.deepEqual(await locations('vscode.executeDefinitionProvider', include, methodUses[0]),
        positionsFor(include, [declaration]));
    assert.deepEqual(await locations('vscode.executeDefinitionProvider', include, parameterUse),
        positionsFor(include, [parameterDeclaration]));
    assert.deepEqual(await locations('vscode.executeDefinitionProvider', include, localUse),
        positionsFor(include, [localDeclaration]));
    const hover = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider', include.uri, include.positionAt(methodUses[0] + 1));
    assert.match(hover.flatMap(hit => hit.contents.map(part =>
        typeof part === 'string' ? part : part.value)).join('\n'), /\bfloat\s+tone\b/);

    assert.deepEqual(await locations('vscode.executeReferenceProvider', include, methodUses[0]), fieldKeys);
    assert.deepEqual(await locations('vscode.executeReferenceProvider', shader, explicitUses.at(-1)), fieldKeys);
    assert.deepEqual(await locations('vscode.executeReferenceProvider', include, parameterUse),
        positionsFor(include, [parameterDeclaration, parameterUse]).sort());
    assert.deepEqual(await locations('vscode.executeReferenceProvider', include, localUse),
        positionsFor(include, [localDeclaration, localUse]).sort());

    const rename = name => vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
        include.uri, include.positionAt(methodUses[0] + 1), name);
    try {
        const capture = await rename('scale');
        assert.ok(!capture?.entries().length, 'Rename would bind the unqualified field access to a method parameter');
    } catch (error) {
        if (error.code === 'ERR_ASSERTION') throw error;
        assert.match(String(error), /rename|field|capture|shadow|scale/i);
    }

    const edit = await rename(renamed);
    assert.ok(edit);
    const documents = new Map([include, shader].map(doc => [realpathSync(doc.uri.fsPath), doc]));
    const editedKeys = edit.entries().flatMap(([uri, changes]) => {
        const doc = documents.get(realpathSync(uri.fsPath));
        assert.ok(doc);
        return changes.map(change => {
            assert.equal(doc.getText(change.range), field);
            assert.equal(change.newText, renamed);
            return key(uri, change.range.start);
        });
    });
    assert.deepEqual(editedKeys.sort(), fieldKeys);
    assert.ok(await vscode.workspace.applyEdit(edit));

    function exact(original, offsets) {
        let expected = original;
        for (const offset of [...offsets].sort((a, b) => b - a)) {
            expected = expected.slice(0, offset) + renamed + expected.slice(offset + field.length);
        }
        return expected;
    }
    assert.equal(include.getText(), exact(originalInclude, [declaration, ...methodUses]));
    assert.equal(shader.getText(), exact(originalShader, explicitUses));
    for (const doc of [shader, include]) {
        assert.ok(await doc.save(), doc.fileName);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText(), doc.fileName);
    }
    console.log('ADA_CHECK implicit HLSL method fields, shadowed symbols and bound rename across two Passes');
};
