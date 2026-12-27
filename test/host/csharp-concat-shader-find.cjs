const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const original = 'Hidden/UnityShaderAda/ConcatBefore';
const renamed = 'Hidden/UnityShaderLab/ConcatAfter';
const prefix = 'Hidden/UnityShaderAda/';
const suffix = 'ConcatBefore';

function on(doc, lineAnchor, token, inside = 1) {
    const matches = doc.getText().split(/\r?\n/).map((text, line) => ({text, line}))
        .filter(({text}) => text.includes(lineAnchor));
    assert.equal(matches.length, 1, lineAnchor);
    const {text, line} = matches[0];
    const offset = text.indexOf(token);
    assert.ok(offset >= 0, token);
    return new vscode.Position(line, offset + inside);
}

async function request(provider, doc, position, expected, ...args) {
    for (let attempt = 0; attempt < 16; attempt++) {
        try {
            const result = await vscode.commands.executeCommand(provider, doc.uri, position, ...args);
            if (expected(result) || attempt === 15) return result;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled || attempt === 15)
                throw new Error(provider + ' at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
        }
        await delay(125);
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [cs, shader] = await Promise.all(['ShaderLookup.cs', 'NameSource.shader'].map(open));
    assert.equal(cs.languageId, 'csharp');
    const csBefore = cs.getText();
    const shaderBefore = shader.getText();
    await vscode.window.showTextDocument(cs);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const csharpPositions = [
        on(cs, 'Shader First()', prefix), on(cs, 'Shader First()', suffix),
        on(cs, 'Shader Second()', prefix), on(cs, 'Shader Second()', suffix)
    ];
    const definition = 'vscode.executeDefinitionProvider';
    for (const position of csharpPositions) {
        const locations = await request(definition, cs, position, result => result?.length === 1);
        assert.equal(locations?.length, 1, String(position.line));
        const [location] = locations;
        assert.equal(realpathSync(location.uri.fsPath), realpathSync(shader.uri.fsPath));
        assert.equal(shader.getText(location.range), original);
    }
    for (const anchor of ['Shader Dynamic(', 'object Foreign()']) {
        const locations = await request(definition, cs, on(cs, anchor, suffix), () => true);
        assert.equal(locations?.length ?? 0, 0, anchor);
    }

    const completeAt = on(cs, 'Shader First()', suffix, 4);
    const findMatch = result => result?.items.find(item =>
        (typeof item.label === 'string' ? item.label : item.label.label) === original);
    const match = findMatch(await request('vscode.executeCompletionItemProvider', cs, completeAt, findMatch));
    assert.ok(match, 'Catalog completion uses the earlier literal as a fixed prefix');
    assert.equal(match.insertText, suffix);
    assert.equal(cs.getText(match.range instanceof vscode.Range ? match.range : match.range.replacing), suffix);

    const declaration = on(shader, 'Shader "', original);
    const locations = await request('vscode.executeReferenceProvider', shader, declaration,
        result => result?.filter(location => location.uri.toString() === cs.uri.toString()).length === 2);
    const csReferences = locations.filter(location => location.uri.toString() === cs.uri.toString());
    assert.deepEqual(csReferences.map(location => location.range.start.line).sort((a, b) => a - b),
        [csharpPositions[0].line, csharpPositions[2].line], 'One reference per logical call');

    const edit = await request('vscode.executeDocumentRenameProvider', cs, csharpPositions[1],
        result => Boolean(result?.size), renamed);
    assert.ok(edit);
    assert.equal(edit.get(cs.uri).length, 4, 'Rename both parts of both resolved calls');
    assert.equal(edit.get(shader.uri).length, 1);
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    const expected = csBefore
        .replace('"Hidden/UnityShaderAda/" + /* name */ @"ConcatBefore"',
            '"Hidden/UnityShaderLab/" + /* name */ @"ConcatAfter"')
        .replace('@"Hidden/UnityShaderAda/") + ("ConcatBefore"',
            '@"Hidden/UnityShaderLab/") + ("ConcatAfter"');
    assert.equal(cs.getText(), expected);
    assert.equal(shader.getText(), shaderBefore.replace(original, renamed));
    for (const doc of [shader, cs]) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    console.log('ADA_CHECK joined Shader.Find definitions, completion, logical references, and byte-exact rename');
};
