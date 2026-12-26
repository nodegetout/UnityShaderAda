const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const diagnostics = doc => vscode.languages.getDiagnostics(doc.uri).filter(issue => issue.code === 'hlsl-invalid-swizzle');
const key = range => [range.start.line, range.start.character, range.end.line, range.end.character].join(':');

function memberRange(doc, expression, member = expression.slice(expression.lastIndexOf('.') + 1)) {
    const start = doc.getText().indexOf(expression);
    assert.ok(start >= 0, expression);
    const dot = expression.indexOf('.' + member);
    assert.ok(dot > 0, expression);
    const fieldStart = start + dot + 1;
    return new vscode.Range(doc.positionAt(fieldStart), doc.positionAt(fieldStart + member.length));
}

async function expectWarnings(doc, expressions, reason) {
    const ranges = expressions.map(expression => Array.isArray(expression)
        ? memberRange(doc, ...expression)
        : memberRange(doc, expression));
    const wanted = ranges.map(key).sort();
    const report = () => diagnostics(doc).map(issue => key(issue.range)).sort();
    let actual = report();
    const deadline = Date.now() + 10000;
    while (JSON.stringify(actual) !== JSON.stringify(wanted) && Date.now() < deadline) {
        await delay(75);
        actual = report();
    }
    assert.deepEqual(actual, wanted, reason + '\n' +
        diagnostics(doc).map(issue => doc.getText(issue.range) + ' ' + issue.message).join('\n'));
    for (const issue of diagnostics(doc)) assert.equal(issue.severity, vscode.DiagnosticSeverity.Warning);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const doc = await open('Swizzles.hlsl');
    const shared = await open('ContextSwizzle.hlsl');
    const shader = await open('ContextSwizzle.shader');
    const originals = [doc, shared, shader].map(file => [file, file.version, readFileSync(file.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();

    await vscode.window.showTextDocument(doc);
    await expectWarnings(doc, [
        'shortVector.z', 'fullVector.xr', 'fullVector.xyzwx', 'matrix._m02', 'matrix._m00_11',
        ['fullVector.xx =', 'xx'], ['fullVector.xx.xy =', 'xx'], ['fullVector.xx.x =', 'xx'],
        ['(fullVector.xx) =', 'xx'], 'matrix._m00_m00', '++fullVector.xx',
    ], 'Expected warnings only on invalid vector/matrix selections and repeated write channels');

    const editor = await vscode.window.showTextDocument(shared);
    const selection = memberRange(shared, 'sample.z');
    editor.selection = new vscode.Selection(selection.start, selection.start);
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    assert.ok(passes.has('Narrow') && passes.has('Wide'));
    const command = (name, choice) => vscode.commands.executeCommand('unityShaderAda.' + name, choice);
    const selectPass = async name => assert.equal(await command('selectPassContext', {id: passes.get(name)}), true);
    const groupId = JSON.stringify(['multi_compile_local', ['WIDE_FEATURE'], true]);
    const select = async keyword => assert.equal(await command('selectVariant', {groupId, keyword}), true);

    await expectWarnings(shared, [], 'Standalone include');
    await selectPass('Narrow');
    await expectWarnings(shared, ['sample.z'], 'Narrow Pass');
    await select('WIDE_FEATURE');
    await expectWarnings(shared, [], 'Narrow Pass with a wide feature');
    await select('');
    await expectWarnings(shared, ['sample.z'], 'Narrow Pass with the keyword cleared');
    await selectPass('Wide');
    await expectWarnings(shared, [], 'Wide Pass');
    await selectPass('Narrow');
    await expectWarnings(shared, ['sample.z'], 'Return to Narrow Pass');
    await selectPass(undefined);
    await expectWarnings(shared, [], 'Clear the Pass context');

    for (const [file, version, original] of originals) {
        assert.equal(file.version, version);
        assert.equal(file.isDirty, false);
        assert.deepEqual(readFileSync(file.uri.fsPath), original);
    }
    console.log('ADA_CHECK exact HLSL swizzle warning spans, control expressions, shared include Pass and variant refresh');
};
