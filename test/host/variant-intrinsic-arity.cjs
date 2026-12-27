const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const command = (name, options) => vscode.commands.executeCommand('unityShaderAda.' + name, options);
const diagnostics = doc => vscode.languages.getDiagnostics(doc.uri).filter(issue => issue.code === 'hlsl-intrinsic-arity');

async function focus(doc, marker) {
    const editor = await vscode.window.showTextDocument(doc);
    if (marker) {
        const offset = doc.getText().indexOf('// ' + marker);
        assert.ok(offset >= 0, marker);
        const line = doc.lineAt(doc.positionAt(offset).line);
        const caret = new vscode.Position(line.lineNumber, line.firstNonWhitespaceCharacterIndex + 1);
        editor.selection = new vscode.Selection(caret, caret);
    }
}
async function platform(platformClass) {
    assert.equal(await command('selectVariantTarget', {platformClass}), true);
}
async function expectArity(doc, call, phase) {
    const offset = call === undefined ? -1 : doc.getText().indexOf(call);
    const range = offset < 0 ? undefined : new vscode.Range(doc.positionAt(offset), doc.positionAt(offset + 'lerp'.length));
    if (call !== undefined) assert.ok(range, call);

    const deadline = Date.now() + 10000;
    let actual = diagnostics(doc);
    const matches = items => range ? items.length === 1 && items[0].range.isEqual(range) : items.length === 0;
    while (!matches(actual) && Date.now() < deadline) {
        await delay(75);
        actual = diagnostics(doc);
    }
    assert.ok(matches(actual), phase + ': ' + actual.map(issue =>
        (issue.range.start.line + 1) + ' ' + doc.getText(issue.range) + ' ' + issue.message).join(', '));
    for (const issue of actual) {
        assert.equal(issue.severity, vscode.DiagnosticSeverity.Warning);
        assert.equal(doc.getText(issue.range), 'lerp');
        assert.match(issue.message, /lerp expects 3 arguments but received 2/i);
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = file => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', file));
    const [embedded, external, include, compute, controls, overloads, shared] = await Promise.all([
        'EmbeddedArity.shader', 'ExternalArity.shader', 'ExternalArity.hlsl', 'KernelArity.compute',
        'ArityControls.shader', 'UserOverloads.hlsl', 'SharedArity.shader',
    ].map(open));
    const originals = [embedded, external, include, compute, controls, overloads, shared]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));

    await focus(embedded, 'EMBEDDED_CURSOR');
    await platform('desktop');
    await expectArity(embedded, 'lerp(', 'Desktop omits the third argument');
    await platform('mobile');
    await expectArity(embedded, undefined, 'Mobile provides the third argument');
    await platform('desktop');
    await expectArity(embedded, 'lerp(', 'Desktop reactivates the same warning');
    await platform(null);
    await expectArity(embedded, undefined, 'Automatic platform cannot prove the call arity');

    const passes = new Map(shaderPasses(external.uri.fsPath, external.getText()).map(pass => [pass.passName, pass.id]));
    assert.ok(passes.has('Short') && passes.has('Full'));
    await focus(include);
    assert.equal(await command('selectPassContext', {id: passes.get('Short')}), true);
    await expectArity(include, 'lerp(', 'Short Pass leaves the included call incomplete');
    assert.equal(await command('selectPassContext', {id: passes.get('Full')}), true);
    await expectArity(include, undefined, 'Full Pass completes the same included call');

    await focus(compute);
    assert.equal(await command('selectComputeKernel', {name: 'ShortKernel'}), true);
    await expectArity(compute, 'lerp(', 'Short kernel leaves the call incomplete');
    assert.equal(await command('selectComputeKernel', {name: 'FullKernel'}), true);
    await expectArity(compute, undefined, 'Full kernel completes the same call');
    assert.equal(await command('selectComputeKernel', {name: 'ShortKernel'}), true);
    await expectArity(compute, 'lerp(', 'Return to the short kernel');
    assert.equal(await command('selectComputeKernel', {}), true);
    await expectArity(compute, undefined, 'All kernels do not prove the call arity');

    await focus(controls, 'CONTROL_CURSOR');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await expectArity(controls, 'lerp(0.25, 0.75)', 'Only the clean malformed lerp should warn, not the macro or included overload');

    await focus(shared, 'SHARED_A');
    await platform('mobile');
    await focus(shared, 'SHARED_B');
    await platform('desktop');
    await expectArity(shared, 'lerp(', 'Shared call with one short Pass');
    await platform('mobile');
    await expectArity(shared, undefined, 'Shared call has sufficient arguments in both Passes');
    await focus(shared, 'SHARED_A');
    await platform('desktop');
    await focus(shared, 'SHARED_B');
    await platform('desktop');
    await expectArity(shared, 'lerp(', 'The same shared call reports once with both Passes short');

    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK variant intrinsic arity in embedded programs, shared blocks, selected includes and Compute kernels');
};
