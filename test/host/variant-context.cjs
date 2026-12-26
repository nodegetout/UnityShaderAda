const assert = require('node:assert/strict');
const vscode = require('vscode');
const {readFileSync} = require('node:fs');
const {shaderPasses} = require('../../out/passContexts');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const shader = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'VariantSmoke.shader'));
    const include = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Shared.hlsl'));
    const editor = await vscode.window.showTextDocument(include);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const shaderOriginal = shader.getText();
    const passes = shaderPasses(shader.uri.fsPath, shaderOriginal).map(pass => pass.id);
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
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi:'metal', stage:'vertex'}));
    assert.ok((await macros()).includes('SHADER_API_METAL'));

    editor.selection = new vscode.Selection(position('SelectedVariantColor'), position('SelectedVariantColor'));
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword: 'FEATURE_ON'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
    assert.match(await definition('SelectedPassColor'), /1, 0, 0/);

    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[1]}));
    assert.match(await definition('SelectedPassColor'), /0, 1, 0/);
    assert.match(await definition('SelectedVariantColor'), /0, 0, 0/);
    const visible = await macros();
    assert.ok(visible.includes('PASS_B') && !visible.includes('PASS_A'));
    assert.ok(!visible.includes('SHADER_API_METAL'));
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi:'vulkan', stage:'fragment'}));
    assert.ok((await macros()).includes('SHADER_API_VULKAN'));
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[0]}));
    assert.ok((await macros()).includes('SHADER_API_METAL'));
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[1]}));

    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword: 'FEATURE_ON'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {mode: 'default'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 0/);
    // The active Pass should survive an edit that shifts all ShaderLab positions.
    const edit = new vscode.WorkspaceEdit();
    edit.insert(shader.uri, new vscode.Position(0, 0), '// unsaved edit in isolated fixture\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.match(await definition('SelectedPassColor'), /0, 1, 0/);
    assert.equal(readFileSync(shader.uri.fsPath, 'utf8'), shaderOriginal);
    assert.equal(include.isDirty, false);
    console.log('ADA_CHECK Pass A/B, targets and FEATURE_ON on/off select the correct shared include definitions and macros');
};
