const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const code = 'hlsl-output-argument';
const diagnostics = doc => vscode.languages.getDiagnostics(doc.uri).filter(issue => issue.code === code);

async function assertWarning(doc, call, argument) {
    const offset = doc.getText().indexOf(call);
    const argumentOffset = call.indexOf(argument);
    assert.ok(offset >= 0 && argumentOffset >= 0, call);
    const start = offset + argumentOffset;
    const expectedRange = new vscode.Range(doc.positionAt(start), doc.positionAt(start + argument.length));

    const deadline = Date.now() + 10000;
    let warnings = diagnostics(doc);
    while (!warnings.length && Date.now() < deadline) {
        await delay(75);
        warnings = diagnostics(doc);
    }
    assert.equal(warnings.length, 1, doc.fileName);
    const [warning] = warnings;
    assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
    assert.ok(warning.range.isEqual(expectedRange),
        'Expected ' + argument + ' but got ' + doc.getText(warning.range) + ' in ' + doc.fileName);
    assert.equal(doc.getText(warning.range), argument);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const clean = await Promise.all(['OutputArguments.shader', 'OutputArguments.hlsl', 'OutputArguments.compute'].map(open));
    const cases = [
        ['BadLiteral.shader', 'SetTone(0.25);', '0.25'],
        ['BadExpression.shader', 'Bump(value + 1.0);', 'value + 1.0'],
        ['BadConst.shader', 'SetTone(value);', 'value'],
        ['BadSwizzle.shader', 'SetPair(lanes.xx);', 'lanes.xx'],
        ['BadSincos.shader', 'sincos(0.0, 0.25, cosine);', '0.25'],
        ['ArgumentControls.hlsl', 'Witness(1.25);', '1.25'],
    ];
    const rejected = await Promise.all(cases.map(async ([name, call, argument]) => [await open(name), call, argument]));
    const variant = await open('VariantOutput.shader');
    const shared = await open('VariantOutput.hlsl');
    const originals = [...clean, ...rejected.map(([doc]) => doc), variant, shared].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);

    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, call, argument] of rejected) {
        await vscode.window.showTextDocument(doc);
        // The final case also ensures the overload, macro, and intrinsic shadow controls emit no extra warnings.
        await assertWarning(doc, call, argument);
    }
    for (const doc of clean) {
        assert.deepEqual(diagnostics(doc), [], doc.fileName);
    }
    const editor = await vscode.window.showTextDocument(variant);
    const call = 'ChooseLocal(0.25);';
    const offset = variant.getText().indexOf(call);
    assert.ok(offset >= 0, call);
    const caret = variant.positionAt(offset + 1);
    editor.selection = new vscode.Selection(caret, caret);
    const select = selection => vscode.commands.executeCommand('unityShaderAda.selectVariant', selection);
    const groupId = JSON.stringify(['multi_compile_local', ['OUTPUT_REQUIRED'], true]);

    assert.equal(await select({mode: 'default'}), true);
    assert.deepEqual(diagnostics(variant), []);
    assert.equal(await select({groupId, keyword: 'OUTPUT_REQUIRED'}), true);
    await assertWarning(variant, call, '0.25');
    assert.equal(await select({groupId, keyword: ''}), true);
    const deadline = Date.now() + 10000;
    while (diagnostics(variant).length && Date.now() < deadline) await delay(75);
    assert.deepEqual(diagnostics(variant), [], 'Clearing the output keyword should remove the warning');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK HLSL output argument warning ranges, writable arguments, overload viability and name shadowing');
};
