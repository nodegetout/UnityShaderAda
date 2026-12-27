const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const shaderName = 'Hidden/UnityShaderAda/IndexedSymbols';

async function provider(name, ...args) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, ...args) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(name + ' repeatedly canceled for ' + args[0], {cause: error});
            await delay(125 * attempt);
        }
    }
}

const workspace = name => provider('vscode.executeWorkspaceSymbolProvider', name);
const outline = doc => provider('vscode.executeDocumentSymbolProvider', doc.uri);

function position(source, index) {
    const prefix = source.slice(0, index).split('\n');
    return new vscode.Position(prefix.length - 1, prefix.at(-1).length);
}
function range(uri, source, anchor, selected) {
    const initial = source.indexOf(anchor);
    const start = anchor.indexOf(selected);
    assert.ok(initial >= 0 && initial === source.lastIndexOf(anchor), anchor);
    assert.ok(start >= 0, selected);
    const offset = initial + start;
    return {uri, range: new vscode.Range(position(source, offset), position(source, offset + selected.length))};
}
function locationKey(location) {
    const {start, end} = location.range;
    return [realpathSync(location.uri.fsPath), start.line, start.character, end.line, end.character].join(':');
}
async function expectSymbols(name, expected) {
    const wanted = expected.map(locationKey).sort();
    const deadline = Date.now() + 10000;
    let matches;
    let actual;
    do {
        matches = (await workspace(name)).filter(symbol => symbol.name === name);
        actual = matches.map(symbol => locationKey(symbol.location)).sort();
        if (JSON.stringify(actual) === JSON.stringify(wanted)) break;
        await delay(75);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, wanted, name);
    return matches;
}
function child(parent, name) {
    const found = (parent.children ?? []).filter(item => item.name === name);
    assert.equal(found.length, 1, 'Expected ' + name + ' under ' + parent.name);
    return found[0];
}
function exactSelection(doc, symbol, anchor, selected) {
    assert.ok(symbol.selectionRange.isEqual(range(doc.uri, doc.getText(), anchor, selected).range), symbol.name);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const asset = (project, name) => vscode.Uri.joinPath(root, project, 'Assets', name);
    const a = asset('ProjectA', 'Symbols.shader');
    const b = asset('ProjectB', 'Symbols.shader');
    const header = asset('ProjectA', 'Types.hlsl');
    const compute = asset('ProjectA', 'Work.compute');
    const fixtures = new Map([a, b, header, compute].map(uri => [uri, readFileSync(uri.fsPath, 'utf8')]));
    const source = uri => fixtures.get(uri);
    const loc = (uri, anchor, token) => range(uri, source(uri), anchor, token);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    assert.ok(extension);

    for (const uri of fixtures.keys()) {
        assert.ok(!vscode.workspace.textDocuments.some(doc => doc.uri.toString() === uri.toString()),
            'Fixture should initially be closed: ' + uri.fsPath);
    }
    await expectSymbols(shaderName, [loc(a, 'Shader "' + shaderName + '"', shaderName), loc(b, 'Shader "' + shaderName + '"', shaderName)]);
    assert.equal(extension.isActive, true, 'Workspace search should work on cold startup before opening any shader');
    await expectSymbols(shaderName + '/NORTH', [loc(a, 'Name "North"', 'North'), loc(b, 'Name "North"', 'North')]);
    await expectSymbols('_IndexedTint', [loc(a, '_IndexedTint ("Tint"', '_IndexedTint'), loc(b, '_IndexedTint ("Tint"', '_IndexedTint')]);
    await expectSymbols('SharedCurve', [loc(a, 'float SharedCurve(float value)', 'SharedCurve'), loc(b, 'float SharedCurve(float value)', 'SharedCurve')]);
    const inNorth = 'float DuplicateStage(float value) { return SharedCurve(value); } // NORTH';
    const inSouth = 'float DuplicateStage(float value) { return SharedCurve(value); } // SOUTH';
    const duplicates = await expectSymbols('DuplicateStage', [
        loc(a, inNorth, 'DuplicateStage'), loc(a, inSouth, 'DuplicateStage'), loc(b, inNorth, 'DuplicateStage'),
    ]);
    const containers = duplicates.filter(item => realpathSync(item.location.uri.fsPath) === a.fsPath)
        .map(item => item.containerName);
    assert.equal(containers.length, 2);
    assert.ok(containers.every(Boolean));
    assert.notEqual(containers[0], containers[1], 'Duplicate functions in the same file need different Pass containers');
    await expectSymbols('IndexedPayload', [loc(header, 'struct IndexedPayload', 'IndexedPayload')]);
    await expectSymbols('payloadValue', [loc(header, 'float payloadValue;', 'payloadValue')]);
    await expectSymbols('EvaluatePayload', [loc(header, 'float EvaluatePayload(float gain)', 'EvaluatePayload')]);
    await expectSymbols('IndexedKernel', [loc(compute, '#pragma kernel IndexedKernel', 'IndexedKernel')]);
    await expectSymbols('ComputeHelper', [loc(compute, 'float ComputeHelper(float value)', 'ComputeHelper')]);
    assert.deepEqual(await workspace('LibrarySymbolLeak'), []);
    assert.deepEqual(await workspace('NonProjectSymbolLeak'), []);

    const shader = await vscode.workspace.openTextDocument(a);
    await vscode.window.showTextDocument(shader);
    const [tree] = await outline(shader);
    assert.equal(tree.name, 'Shader ' + shaderName);
    exactSelection(shader, child(child(tree, 'Properties'), '_IndexedTint'), '_IndexedTint ("Tint"', '_IndexedTint');
    exactSelection(shader, child(child(tree, 'HLSLINCLUDE'), 'SharedCurve'), 'float SharedCurve(float value)', 'SharedCurve');
    const sub = child(tree, 'SubShader');
    for (const [name, anchor] of [['North', inNorth], ['South', inSouth]]) {
        const program = child(child(sub, 'Pass ' + name), 'HLSLPROGRAM');
        exactSelection(shader, child(program, 'DuplicateStage'), anchor, 'DuplicateStage');
    }

    const types = await vscode.workspace.openTextDocument(header);
    await vscode.window.showTextDocument(types);
    const structure = child({name: types.fileName, children: await outline(types)}, 'IndexedPayload');
    exactSelection(types, child(structure, 'payloadValue'), 'float payloadValue;', 'payloadValue');
    exactSelection(types, child(structure, 'EvaluatePayload'), 'float EvaluatePayload(float gain)', 'EvaluatePayload');

    const kernel = await vscode.workspace.openTextDocument(compute);
    await vscode.window.showTextDocument(kernel);
    const kernelTree = {name: kernel.fileName, children: await outline(kernel)};
    exactSelection(kernel, child(kernelTree, 'IndexedKernel'), '#pragma kernel IndexedKernel', 'IndexedKernel');
    exactSelection(kernel, child(kernelTree, 'ComputeHelper'), 'float ComputeHelper(float value)', 'ComputeHelper');

    const shaderEditor = await vscode.window.showTextDocument(shader);
    const rename = loc(a, inNorth, 'DuplicateStage').range;
    assert.ok(await shaderEditor.edit(edit => {
        edit.insert(new vscode.Position(0, 0), '// unsaved symbol shift\n\n');
        edit.replace(rename, 'UnsavedStage');
    }));
    assert.equal(shader.isDirty, true);
    const changed = shader.getText();
    await expectSymbols('UnsavedStage', [range(a, changed, inNorth.replace('DuplicateStage', 'UnsavedStage'), 'UnsavedStage')]);
    await expectSymbols('DuplicateStage', [range(a, changed, inSouth, 'DuplicateStage'), loc(b, inNorth, 'DuplicateStage')]);
    assert.equal(readFileSync(a.fsPath, 'utf8'), source(a), 'The disk file must keep the original symbol and line offsets');

    const created = asset('ProjectA', 'Created.hlsl');
    const createdSource = 'float NewlyCreatedSymbol() { return 0; }\n';
    await vscode.workspace.fs.writeFile(created, Buffer.from(createdSource));
    await expectSymbols('NewlyCreatedSymbol', [range(created, createdSource, 'float NewlyCreatedSymbol()', 'NewlyCreatedSymbol')]);
    await vscode.workspace.fs.delete(created);
    const deadline = Date.now() + 10000;
    let deleted = await workspace('NewlyCreatedSymbol');
    while (deleted.length && Date.now() < deadline) {
        await delay(75);
        deleted = await workspace('NewlyCreatedSymbol');
    }
    assert.deepEqual(deleted, []);
    for (const [uri, original] of fixtures) assert.equal(readFileSync(uri.fsPath, 'utf8'), original);

    console.log('ADA_CHECK exact project workspace symbols, contextual duplicates, outline hierarchy, unsaved overlay and cache create/delete refresh');
};
