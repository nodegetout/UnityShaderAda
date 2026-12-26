const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const openAsset = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await openAsset('VariantSkip.shader');
    const include = await openAsset('Shared.hlsl');
    const editor = await vscode.window.showTextDocument(include);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(require('node:path').join(extension.extensionPath, 'out', 'passContexts'));
    const passes = shaderPasses(shader.uri.fsPath, shader.getText());
    assert.equal(passes.length, 2);
    const groupId = JSON.stringify(['multi_compile_local', ['CUT', 'KEEP'], true]);
    const fullGroupId = JSON.stringify(['multi_compile_local', ['FULL'], false]);
    const position = name => include.positionAt(include.getText().lastIndexOf(name + '()') + 1);
    const definition = async (name, expected) => {
        const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', include.uri, position(name));
        assert.equal(locations?.length, 1, name);
        assert.equal(locations[0].uri.fsPath, include.uri.fsPath);
        assert.equal(include.lineAt(locations[0].range.start.line).text, `float ${name}() { return ${expected}; }`);
    };
    const selectPass = async index => {
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {id: passes[index].id}), true);
    };
    const select = (keyword, id = groupId) => vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId: id, keyword});
    editor.selection = new vscode.Selection(position('Mode'), position('Mode'));

    await selectPass(0);
    assert.equal(await select('CUT'), false);
    assert.equal(await select('FULL', fullGroupId), false);
    await definition('Mode', 3);
    await definition('Required', 5);
    assert.equal(await select('KEEP'), true);
    await definition('Mode', 2);
    assert.equal(await select('CUT'), false);
    await definition('Mode', 2);

    await selectPass(1);
    assert.equal(await select('KEEP'), true);
    await definition('Mode', 2);
    assert.equal(await select('CUT'), true);
    await definition('Mode', 1);
    assert.equal(await select('FULL', fullGroupId), true);
    await definition('Required', 4);

    await selectPass(0);
    await definition('Mode', 2);
    await definition('Required', 5);
    console.log('PASS: included skip_variants reject only stripped choices in the active Pass and F12 follows the selected branch.');
};
