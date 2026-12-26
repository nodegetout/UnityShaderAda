const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const unusedLocal = 'hlsl-unused-local';
const unusedAssignment = 'hlsl-unused-assignment';
const codes = new Set([unusedLocal, unusedAssignment]);
const groupId = JSON.stringify(['multi_compile_local', ['DIAG_ALT'], true]);

function hint(doc, name, code, anchor) {
    const offset = doc.getText().indexOf(anchor);
    assert.ok(offset >= 0, anchor);
    const start = offset + anchor.indexOf(name);
    return {name, code, range: new vscode.Range(doc.positionAt(start), doc.positionAt(start + name.length))};
}

async function expectHints(doc, markers, expected, operation) {
    const scope = new Set(markers.map(marker => marker.name));
    const targets = expected.map(marker => marker.code + ':' + marker.name).sort();
    const received = () => vscode.languages.getDiagnostics(doc.uri)
        .filter(item => codes.has(item.code) && scope.has(doc.getText(item.range)));
    const keys = items => items.map(item => item.code + ':' + doc.getText(item.range)).sort();
    const stop = Date.now() + 10000;
    let actual = received();
    while (JSON.stringify(keys(actual)) !== JSON.stringify(targets) && Date.now() < stop) {
        await delay(70);
        actual = received();
    }
    assert.deepEqual(keys(actual), targets, operation);
    for (const target of expected) {
        const item = actual.find(issue => issue.code === target.code && issue.range.isEqual(target.range));
        assert.ok(item, 'Incorrect diagnostic range for ' + target.name + ' (' + operation + ')');
        assert.equal(item.severity, vscode.DiagnosticSeverity.Hint);
        assert.ok(item.tags?.includes(vscode.DiagnosticTag.Unnecessary), target.name);
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('VariantDiagnostics.shader');
    const include = await open('DiagnosticContext.hlsl');
    const standalone = await open('StandaloneDiagnostics.hlsl');
    const compute = await open('KernelDiagnostics.compute');
    const embedded = await open('EmbeddedDiagnostics.shader');
    const originals = [shader, include, standalone, compute, embedded].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    const command = (name, data) => vscode.commands.executeCommand('unityShaderAda.' + name, data);
    const selectPass = async passName => {
        const id = passName && passes.get(passName);
        if (passName) assert.ok(id, passName);
        assert.equal(await command('selectPassContext', {id}), true);
    };
    const selectKeyword = async keyword =>
        assert.equal(await command('selectVariant', {groupId, keyword}), true);
    const fixes = async (doc, range) => (await vscode.commands.executeCommand(
        'vscode.executeCodeActionProvider', doc.uri, range, vscode.CodeActionKind.QuickFix.value)) ?? [];

    await vscode.window.showTextDocument(standalone);
    const normal = hint(standalone, 'standaloneUnused', unusedLocal, 'float standaloneUnused = 1.0;');
    await expectHints(standalone, [normal], [normal], 'standalone invariant');
    assert.ok((await fixes(standalone, normal.range)).some(action => action.title === "Remove unused local 'standaloneUnused'" && action.edit));

    const includeEditor = await vscode.window.showTextDocument(include);
    const firstOnly = hint(include, 'firstOnly', unusedLocal, 'float firstOnly = 0.5;');
    const chosen = hint(include, 'chosen', unusedAssignment, 'float chosen = 0.25;');
    const invariant = hint(include, 'invariantUnused', unusedLocal, 'float invariantUnused = 1.0;');
    const contextual = [firstOnly, chosen];
    includeEditor.selection = new vscode.Selection(chosen.range.start, chosen.range.start);
    await expectHints(include, contextual, [], 'initial static source');

    await selectPass('First');
    await expectHints(include, [invariant, ...contextual], [invariant], 'First default');
    await selectKeyword('DIAG_ALT');
    await expectHints(include, [invariant, ...contextual], [invariant, chosen], 'First DIAG_ALT');
    assert.ok(!(await fixes(include, chosen.range)).some(action => action.title === "Remove unused initializer of 'chosen'"));

    await selectPass('Second');
    await expectHints(include, [invariant, ...contextual], [invariant, firstOnly], 'Second default');
    assert.ok(!(await fixes(include, firstOnly.range)).some(action => action.title === "Remove unused local 'firstOnly'"));
    await selectKeyword('DIAG_ALT');
    await expectHints(include, [invariant, ...contextual], [invariant, firstOnly, chosen], 'Second DIAG_ALT');

    await selectPass('First');
    await expectHints(include, contextual, [chosen], 'First remembered DIAG_ALT');
    await selectKeyword('');
    await expectHints(include, contextual, [], 'First keyword cleared');
    await selectPass(undefined);
    await expectHints(include, contextual, [], 'standalone include restored');

    await vscode.window.showTextDocument(compute);
    const kernelHint = hint(compute, 'computeChosen', unusedAssignment, 'float computeChosen = 0.25;');
    await expectHints(compute, [kernelHint], [], 'unselected Compute kernel');
    assert.equal(await command('selectComputeKernel', {name: 'AlternateKernel'}), true);
    await expectHints(compute, [kernelHint], [kernelHint], 'AlternateKernel');
    assert.equal(await command('selectComputeKernel', {name: 'DefaultKernel'}), true);
    await expectHints(compute, [kernelHint], [], 'DefaultKernel');
    assert.equal(await command('selectComputeKernel', {}), true);
    await expectHints(compute, [kernelHint], [], 'Compute selection cleared');

    const embeddedEditor = await vscode.window.showTextDocument(embedded);
    const embeddedChosen = hint(embedded, 'embeddedChosen', unusedAssignment, 'float embeddedChosen = 0.25;');
    const unselectedMacros = ['fogOn', 'fogOff', 'gammaOn', 'gammaOff']
        .map(name => hint(embedded, name, unusedAssignment, 'float ' + name + ' = 0.25;'));
    const embeddedHints = [embeddedChosen, ...unselectedMacros];
    embeddedEditor.selection = new vscode.Selection(embeddedChosen.range.start, embeddedChosen.range.start);
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await expectHints(embedded, embeddedHints, [], 'embedded program default');
    await selectKeyword('DIAG_ALT');
    await expectHints(embedded, embeddedHints, [embeddedChosen], 'embedded program DIAG_ALT');
    await selectKeyword('');
    await expectHints(embedded, embeddedHints, [], 'embedded program keyword cleared');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version, doc.fileName);
        assert.equal(doc.isDirty, false, doc.fileName);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original, doc.fileName);
    }
    console.log('ADA_CHECK HLSL variant diagnostics refresh across shared Passes, keywords and Compute kernels without editing source');
};
