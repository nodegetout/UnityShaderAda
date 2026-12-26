const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {createHash} = require('node:crypto');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const shader = name => vscode.Uri.file(realpathSync(vscode.Uri.joinPath(root, 'Assets', name).fsPath));
    const good = shader('Good.shader');
    const broken = shader('Broken.shader');
    const hash = uri => createHash('sha256').update(readFileSync(uri.fsPath)).digest('hex');
    const original = [hash(good), hash(broken)];
    const compile = 'unityShaderAda.compileShaderPass';
    const clear = 'unityShaderAda.clearUnityCompilerDiagnostics';
    const liveErrors = () => vscode.languages.getDiagnostics().flatMap(([uri, diagnostics]) =>
        diagnostics.filter(diag => diag.source === 'Unity live compiler').map(diag => ({uri, diag})));

    const goodEditor = await vscode.window.showTextDocument(good);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    assert.deepEqual(extension.packageJSON.extensionDependencies ?? [], []);
    const pragma = goodEditor.document.getText().indexOf('#pragma multi_compile');
    const position = goodEditor.document.positionAt(pragma);
    goodEditor.selection = new vscode.Selection(position, position);
    const groupId = JSON.stringify(['multi_compile', ['LIVE_RED'], true]);
    assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword:'LIVE_RED'}), true);
    const success = await vscode.commands.executeCommand(compile, {passIndex:0});
    assert.equal(success?.compiled, true, JSON.stringify(success));
    assert.deepEqual(success.keywords, ['LIVE_RED']);
    assert.deepEqual(liveErrors(), []);

    const brokenEditor = await vscode.window.showTextDocument(broken);
    const failure = await vscode.commands.executeCommand(compile, {uri:broken, passIndex:0});
    assert.equal(failure?.compiled, false, JSON.stringify(failure));
    const issue = liveErrors().find(({diag}) => /UNDEFINED_LIVE_FIXTURE/.test(diag.message));
    assert.ok(issue, JSON.stringify(liveErrors()));
    assert.equal(issue.uri.fsPath, broken.fsPath);
    assert.equal(issue.diag.severity, vscode.DiagnosticSeverity.Error);
    assert.match(brokenEditor.document.lineAt(issue.diag.range.start.line).text, /UNDEFINED_LIVE_FIXTURE/);

    assert.equal(await brokenEditor.edit(edit => edit.insert(new vscode.Position(0, 0), '// Unsaved\n')), true);
    assert.deepEqual(liveErrors(), []);
    assert.equal(await vscode.commands.executeCommand(compile, {uri:broken, passIndex:0}), undefined);
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    await vscode.commands.executeCommand(compile, {uri:broken, passIndex:0});
    assert.ok(liveErrors().length);
    await vscode.commands.executeCommand(clear);
    assert.deepEqual(liveErrors(), []);
    assert.deepEqual([hash(good), hash(broken)], original);
    console.log('ADA_CHECK VS Code forwarded the selected variant to Unity, located a real compiler error, discarded stale diagnostics and refused unsaved source.');
};
