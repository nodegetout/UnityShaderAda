const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: pause} = require('node:timers/promises');
const vscode = require('vscode');

const original = 'Hidden/UnityShaderAda/SymbolTarget';
const oldLiteral = 'Hidden/UnityShaderAda/RenameTarget';
const newLiteral = 'Hidden/UnityShaderLab/RenamedTarget';

function at(doc, anchor, token, inside = 1) {
    const text = doc.getText();
    const anchorOffset = text.indexOf(anchor);
    assert.ok(anchorOffset >= 0, anchor);
    const offset = text.indexOf(token, anchorOffset);
    assert.ok(offset >= 0 && offset < text.indexOf('\n', anchorOffset), token);
    return doc.positionAt(offset + inside);
}

async function request(provider, doc, position, ready, ...args) {
    for (let attempt = 0; attempt < 16; attempt++) {
        try {
            const result = await vscode.commands.executeCommand(provider, doc.uri, position, ...args);
            if (ready(result) || attempt === 15) return result;
        } catch (error) {
            if (!/Canceled/i.test(error?.message ?? '') || attempt === 15) throw error;
        }
        await pause(125);
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', ...name.split('/')));
    const [cs, names, shader, noEngine, excluded, renameCs, renameShader] = await Promise.all([
        'Lookup/ShaderLookup.cs', 'Names/ShaderNames.cs', 'SymbolTarget.shader',
        'NoEngine/Shader.cs', 'Excluded/Excluded.cs', 'Lookup/RenameLookup.cs', 'RenameTarget.shader'
    ].map(open));
    await vscode.window.showTextDocument(cs);
    await vscode.window.showTextDocument(names);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const definition = 'vscode.executeDefinitionProvider';
    const completion = 'vscode.executeCompletionItemProvider';
    const references = 'vscode.executeReferenceProvider';
    const rename = 'vscode.executeDocumentRenameProvider';
    const resolved = [
        ['Local()', 'SameFile'], ['CrossFile()', 'OtherPart'], ['CrossAssembly()', 'Values.Shared'],
        ['Interpolation()', 'Values.Suffix'], ['Literal()', 'SymbolTarget'], ['ActiveBranch()', 'Values.Shared'],
        ['Qualified()', 'Ada.Names.ShaderNames.Shared']
    ];
    for (const [anchor, token] of resolved) {
        const locations = await request(definition, cs, at(cs, anchor, token), result => result?.length === 1);
        assert.equal(locations?.length, 1, anchor);
        assert.equal(locations[0].uri.fsPath, shader.uri.fsPath);
        assert.equal(shader.getText(locations[0].range), original);
    }
    for (const [doc, anchor, token] of [
        [cs, 'Dynamic(', 'suffix'], [cs, 'Foreign()', original], [cs, 'Shadow()', original],
        [cs, 'InactiveBranch()', original], [noEngine, 'Lookup()', original], [excluded, 'Lookup()', original],
    ]) {
        const locations = await request(definition, doc, at(doc, anchor, token), () => true);
        assert.equal(locations?.length ?? 0, 0, anchor);
    }
    const referencePosition = at(shader, 'Shader "', original);
    const matches = await request(references, shader, referencePosition,
        result => result?.filter(location => location.uri.fsPath === cs.uri.fsPath).length === resolved.length);
    assert.deepEqual(matches.filter(location => location.uri.fsPath === cs.uri.fsPath).map(location => location.range.start.line),
        resolved.map(([anchor, token]) => at(cs, anchor, token).line));
    const fromConstant = await request(references, cs, at(cs, 'CrossAssembly()', 'Values.Shared'),
        result => result?.length === matches.length);
    const locations = values => values.map(location => [location.uri.toString(),
        location.range.start.line, location.range.start.character, location.range.end.line, location.range.end.character]);
    assert.deepEqual(locations(fromConstant), locations(matches));
    const findCompletion = result => result?.items.find(item =>
        (typeof item.label === 'string' ? item.label : item.label.label) === original);
    const completed = findCompletion(await request(completion, cs, at(cs, 'Literal()', 'SymbolTarget', 4), findCompletion));
    assert.equal(completed?.insertText, 'SymbolTarget');
    const beforeLookup = cs.getText();
    const beforeNames = names.getText();
    const beforeShader = shader.getText();
    const forbidden = await vscode.commands.executeCommand(rename, shader.uri, referencePosition,
        'Hidden/UnityShaderAda/Blocked').catch(error => {
        assert.match(error.message, /computed Shader\.Find argument/);
    });
    assert.equal(forbidden?.size ?? 0, 0, 'A computed use blocks shader rename');
    assert.equal(cs.getText(), beforeLookup);
    assert.equal(names.getText(), beforeNames);
    assert.equal(shader.getText(), beforeShader);

    const editor = await vscode.window.showTextDocument(names);
    await editor.edit(edit => edit.replace(new vscode.Range(at(names, 'const string Suffix', 'SymbolTarget', 0),
        at(names, 'const string Suffix', 'SymbolTarget', 'SymbolTarget'.length)), 'DraftOnly'));
    assert.equal(names.isDirty, true);
    const missing = await request(definition, cs, at(cs, 'CrossAssembly()', 'Values.Shared'), result => !result?.length);
    assert.equal(missing?.length ?? 0, 0, 'Changes in referenced assemblies take effect before saving');
    const local = await request(definition, cs, at(cs, 'Local()', 'SameFile'), result => result?.length === 1);
    assert.equal(local?.length, 1, 'A distinct constant still binds');
    assert.equal(readFileSync(names.uri.fsPath, 'utf8'), beforeNames);
    await vscode.commands.executeCommand('workbench.action.files.revert');

    const renameBefore = renameCs.getText();
    const renamePosition = at(renameShader, 'Shader "', oldLiteral);
    const edit = await request(rename, renameShader, renamePosition, result => Boolean(result?.size), newLiteral);
    assert.equal(edit?.get(renameCs.uri).length, 3);
    assert.equal(edit.get(renameShader.uri).length, 1);
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    assert.equal(renameCs.getText(), renameBefore
        .replace('@"Hidden/UnityShaderAda/" + /* keep */ "RenameTarget"', '@"Hidden/UnityShaderLab/" + /* keep */ "RenamedTarget"')
        .replace('=> Find("' + oldLiteral + '")', '=> Find("' + newLiteral + '")'));
    assert.equal(renameShader.getText().includes('Shader "' + newLiteral + '"'), true);
    assert.equal(await renameCs.save(), true);
    assert.equal(await renameShader.save(), true);
    console.log('ADA_CHECK Roslyn-bound Shader.Find definitions, references, completion, draft dependency and safe rename');
};
