const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'VariantPlatform.shader');
    const editor = await vscode.window.showTextDocument(uri);
    const doc = editor.document;
    const original = doc.getText();
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const position = name => {
        const offset = original.lastIndexOf(name + '()');
        assert.ok(offset >= 0, name);
        return doc.positionAt(offset + 1);
    };
    const cursor = position('PlatformValue');
    editor.selection = new vscode.Selection(cursor, cursor);
    const target = choice => vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', choice);
    const definition = async (name, expected) => {
        const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, position(name));
        assert.equal(definitions?.length, 1, name);
        assert.equal(definitions[0].uri.fsPath, uri.fsPath);
        assert.equal(doc.lineAt(definitions[0].range.start.line).text.trim(), `float ${name}() { return ${expected}; }`);
    };
    const macros = async () => {
        const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, cursor);
        return result.items.filter(item => item.detail === 'HLSL macro').map(item => item.label);
    };

    assert.equal(await target({platformClass: 'desktop', graphicsApi: 'metal', stage: 'geometry'}), true);
    await definition('PlatformValue', 1);
    await definition('GraphicsValue', 4);
    await definition('StageValue', 6);
    const desktop = await macros();
    assert.ok(desktop.includes('SHADER_API_DESKTOP'));
    assert.ok(!desktop.includes('SHADER_API_MOBILE'));

    assert.equal(await target({platformClass: 'mobile'}), true);
    await definition('PlatformValue', 2);
    await definition('GraphicsValue', 4);
    const mobile = await macros();
    assert.ok(mobile.includes('SHADER_API_MOBILE'));
    assert.ok(!mobile.includes('SHADER_API_DESKTOP'));

    assert.equal(await target({stage: 'hull'}), true);
    await definition('StageValue', 7);
    assert.equal(await target({stage: 'domain'}), true);
    await definition('StageValue', 8);
    await definition('PlatformValue', 2);

    assert.equal(await target({platformClass: null}), true);
    await definition('GraphicsValue', 4);
    await definition('StageValue', 8);
    const automatic = await macros();
    assert.ok(automatic.includes('SHADER_API_METAL'));
    assert.ok(automatic.includes('SHADER_STAGE_DOMAIN'));
    assert.ok(!automatic.includes('SHADER_API_DESKTOP') && !automatic.includes('SHADER_API_MOBILE'));
    assert.equal(doc.isDirty, false);
    assert.equal(readFileSync(uri.fsPath, 'utf8'), original);
    console.log('PASS: desktop/mobile class, Metal, geometry/hull/domain, and an independent platform reset.');
};
