const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {createHash} = require('node:crypto');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const shader = vscode.Uri.file(realpathSync(vscode.Uri.joinPath(root, 'Assets', 'Smoke.shader').fsPath));
    const sum = () => createHash('sha256').update(readFileSync(shader.fsPath)).digest('hex');
    const original = sum();
    const log = vscode.Uri.file(process.env.ADA_UNITY_COMPILER_LOG);
    const wrongProject = vscode.Uri.file(process.env.ADA_UNITY_OTHER_LOG);
    const allImported = () => vscode.languages.getDiagnostics().flatMap(([uri, diagnostics]) =>
        diagnostics.filter(diag => diag.source === 'Unity compiler').map(diag => [uri, diag]));

    assert.equal(await vscode.commands.executeCommand('unityShaderAda.importUnityCompilerLog', wrongProject), undefined);
    assert.deepEqual(allImported(), []);
    assert.equal(await vscode.commands.executeCommand('unityShaderAda.importUnityCompilerLog', log), 1);
    const [[uri, issue]] = allImported();
    assert.equal(uri.fsPath, shader.fsPath);
    assert.equal(issue.severity, vscode.DiagnosticSeverity.Error);
    assert.equal(issue.range.start.line, 5);
    if (process.env.ADA_UNITY_REAL_COMPILER_LOG === '0') assert.equal(issue.range.start.character, 2);
    assert.match(issue.message, /Surface shaders are no longer supported/);
    await vscode.commands.executeCommand('unityShaderAda.clearUnityCompilerDiagnostics');
    assert.deepEqual(allImported(), []);
    assert.equal(sum(), original);
    console.log('ADA_CHECK Unity compiler import, location, project isolation and clear passed; Shader SHA-256 unchanged');
};
