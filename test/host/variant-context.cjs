const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const shader = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'VariantSmoke.shader'));
    const include = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Shared.hlsl'));
    const editor = await vscode.window.showTextDocument(include);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const passes = [...shader.getText().matchAll(/CGPROGRAM/g)].map(match => shader.uri.fsPath + '#' + match.index);
    assert.equal(passes.length, 2);
    const groupId = JSON.stringify(['multi_compile_local', ['FEATURE_ON'], true]);

    const position = name => {
        const offset = include.getText().lastIndexOf(name + '()');
        assert.ok(offset >= 0, name);
        return include.positionAt(offset + 1);
    };
    const definition = async name => {
        const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', include.uri, position(name));
        assert.equal(locations[0]?.uri.fsPath, include.uri.fsPath);
        return include.lineAt(locations[0].range.start.line).text;
    };
    const macros = async () => {
        const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider',
            include.uri, position('SelectedPassColor'));
        return result.items.filter(item => item.detail === 'HLSL macro').map(item => item.label);
    };

    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[0]}));
    assert.match(await definition('SelectedPassColor'), /1, 0, 0/);
    assert.match(await definition('SelectedVariantColor'), /0, 0, 0/);
    assert.ok((await macros()).includes('PASS_A'));

    editor.selection = new vscode.Selection(position('SelectedVariantColor'), position('SelectedVariantColor'));
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword: 'FEATURE_ON'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
    assert.match(await definition('SelectedPassColor'), /1, 0, 0/);

    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[1]}));
    assert.match(await definition('SelectedPassColor'), /0, 1, 0/);
    assert.match(await definition('SelectedVariantColor'), /0, 0, 0/);
    const visible = await macros();
    assert.ok(visible.includes('PASS_B') && !visible.includes('PASS_A'));

    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword: 'FEATURE_ON'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {mode: 'default'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 0/);
    assert.equal(include.isDirty, false);
    assert.equal(shader.isDirty, false);
    console.log('ADA_CHECK Pass A/B and FEATURE_ON on/off select the correct shared include definitions and macros');
};
