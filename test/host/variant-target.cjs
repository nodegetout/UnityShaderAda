const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'PlatformStage.shader');
    const editor = await vscode.window.showTextDocument(uri);
    const doc = editor.document;
    const original = readFileSync(uri.fsPath, 'utf8');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const position = name => doc.positionAt(doc.getText().lastIndexOf(name + '()') + 1);
    editor.selection = new vscode.Selection(position('VertexTint'), position('VertexTint'));
    const target = choice => vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', choice);
    const definition = async name => {
        const [definition] = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, position(name));
        assert.equal(definition?.uri.fsPath, uri.fsPath);
        return doc.lineAt(definition.range.start.line).text;
    };
    const macros = async () => {
        const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, position('VertexTint'));
        return result.items.filter(item => item.detail === 'HLSL macro').map(item => item.label);
    };

    assert.equal(await target({graphicsApi:'metal', stage:'vertex'}), true);
    assert.match(await definition('PlatformTint'), /return 1\.0/);
    assert.match(await definition('VertexTint'), /return 1\.0/);
    assert.match(await definition('FragmentTint'), /return 0\.0/);
    let names = await macros();
    assert.ok(names.includes('SHADER_API_METAL') && names.includes('SHADER_STAGE_VERTEX'));
    assert.ok(!names.includes('SHADER_API_VULKAN') && !names.includes('SHADER_STAGE_FRAGMENT'));

    assert.equal(await target({stage:'fragment'}), true);
    assert.match(await definition('PlatformTint'), /return 1\.0/);
    assert.match(await definition('VertexTint'), /return 0\.0/);
    assert.match(await definition('FragmentTint'), /return 1\.0/);
    assert.equal(await target({graphicsApi:'vulkan'}), true);
    assert.match(await definition('PlatformTint'), /return 0\.5/);
    assert.equal(await target({graphicsApi:'unknown'}), false);

    assert.equal(await target({graphicsApi:null, stage:null}), true);
    names = await macros();
    assert.ok(!names.includes('SHADER_API_VULKAN') && !names.includes('SHADER_STAGE_FRAGMENT'));
    assert.equal(readFileSync(uri.fsPath, 'utf8'), original);
    assert.equal(doc.isDirty, false);
    console.log('ADA_CHECK Shader variant target selected graphics API and stage branches, with independent reset and source unchanged.');
};
