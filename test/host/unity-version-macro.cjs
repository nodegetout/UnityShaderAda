const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'UnityVersion.shader');
    const editor = await vscode.window.showTextDocument(uri);
    const doc = editor.document;
    const version = process.env.ADA_UNITY_VERSION;
    const [value, branch] = {
        '2022.3.62f3': ['202239', '0.2'],
        '6000.7.1f1': ['60070001', '0.6'],
        '7000.0.0b2': ['70000000', '0.7']
    }[version];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const source = doc.getText();
    const position = (needle, last = false) => doc.positionAt((last ? source.lastIndexOf(needle) : source.indexOf(needle)) + 1);
    const hover = async pos => (await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, pos))
        .flatMap(item => item.contents).map(content => content.value).join('\n');
    const macro = await hover(position('UNITY_VERSION'));
    assert.ok(macro.includes('#define UNITY_VERSION ' + value), macro);
    assert.ok(macro.includes('Unity ' + version));
    assert.ok(!(await hover(position('UNITY_VERSION', true))).includes('#define UNITY_VERSION'));

    const call = position('VersionTint()', true);
    editor.selection = new vscode.Selection(call, call);
    assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {mode:'default'}), true);
    const [target] = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, call);
    assert.equal(target?.uri.fsPath, uri.fsPath);
    assert.ok(doc.lineAt(target.range.start.line).text.includes('return ' + branch));
    console.log(`ADA_CHECK Unity ${version} hover shows ${value} and resolves the matching shader branch.`);
};
