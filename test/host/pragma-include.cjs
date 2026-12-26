const assert = require('node:assert/strict');
const {join} = require('node:path');
const vscode = require('vscode');

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('PragmaIncludeSmoke.shader');
    const include = await open('Shared.hlsl');
    const editor = await vscode.window.showTextDocument(include);
    const passes = shaderPasses(shader.uri.fsPath, shader.getText());
    assert.equal(passes.length, 2);
    const groupId = JSON.stringify(['multi_compile_local', ['FEATURE_ON'], true]);

    const query = name => {
        const offset = include.getText().lastIndexOf(name + '()');
        assert.ok(offset >= 0, name);
        return include.positionAt(offset + 1);
    };
    const selectPass = index => vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[index].id});
    const selectFeature = () => vscode.commands.executeCommand('unityShaderAda.selectVariant', {
        groupId, keyword: 'FEATURE_ON'
    });
    async function definition(name) {
        const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', include.uri, query(name));
        assert.equal(locations[0]?.uri.fsPath, include.uri.fsPath);
        return include.lineAt(locations[0].range.start.line).text;
    }
    async function macroNames() {
        const results = await vscode.commands.executeCommand(
            'vscode.executeCompletionItemProvider', include.uri, query('SelectedPassColor'));
        return results.items.filter(item => item.detail === 'HLSL macro').map(item => item.label);
    }

    const caret = query('SelectedVariantColor');
    editor.selection = new vscode.Selection(caret, caret);
    assert.equal(await selectPass(0), true);
    if (process.env.UNITY_EDITOR_VERSION?.startsWith('2019.')) {
        assert.equal(await selectFeature(), false);
        assert.ok(!(await macroNames()).includes('FEATURE_ON'));
        console.log('ADA_CHECK Unity 2019 omits pragma-included variant groups');
        return;
    }
    assert.match(await definition('SelectedPassColor'), /1, 0, 0/);
    assert.equal(await selectFeature(), true);
    assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
    assert.ok((await macroNames()).includes('FEATURE_ON'));

    assert.equal(await selectPass(1), true);
    assert.match(await definition('SelectedPassColor'), /0, 1, 0/);
    const legacyOrdinary = process.env.UNITY_EDITOR_VERSION?.startsWith('2022.3.') ?? false;
    assert.equal(await selectFeature(), legacyOrdinary);
    if (legacyOrdinary) {
        assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
        assert.ok((await macroNames()).includes('FEATURE_ON'));
    }
    assert.ok(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {mode: 'default'}));
    assert.match(await definition('SelectedVariantColor'), /0, 0, 0/);
    assert.ok(!(await macroNames()).includes('FEATURE_ON'));

    assert.equal(await selectPass(0), true);
    assert.match(await definition('SelectedVariantColor'), /0, 0, 1/);
    assert.equal(shader.isDirty, false);
    assert.equal(include.isDirty, false);

    const shaderEditor = await vscode.window.showTextDocument(shader);
    const pragma = shader.getText().indexOf('#include_with_pragmas');
    assert.ok(pragma >= 0);
    const position = shader.positionAt(pragma);
    assert.ok(await shaderEditor.edit(edit => edit.insert(position, '#include_with_pragmas "Missing.hlsl"\n')));
    await vscode.window.showTextDocument(include);
    assert.ok(!(await macroNames()).includes('FEATURE_ON'), 'An incomplete pragma graph should keep source branches visible');
    console.log('ADA_CHECK pragma include contributes a group, regular include follows the Unity version profile');
};
