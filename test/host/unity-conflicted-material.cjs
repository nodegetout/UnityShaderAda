const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const selectMaterial = 'unityShaderAda.selectUnityMaterialVariant';
const setKeyword = 'unityShaderAda.setVariantKeyword';
const pragma = '#pragma multi_compile_local _ SELECTED_RED SELECTED_BLUE';
const tint = 'MaterialTint()';

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'Selected.shader');
    const material = vscode.Uri.joinPath(root, 'Assets', 'Direct asset.mat');
    const editor = await vscode.window.showTextDocument(uri);
    const doc = editor.document;
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const source = readFileSync(uri.fsPath, 'utf8');
    const materialBytes = readFileSync(material.fsPath);
    const pragmaStart = source.indexOf(pragma);
    const call = source.lastIndexOf(tint);
    assert.ok(pragmaStart >= 0 && call >= 0);
    const position = doc.positionAt(call + 1);
    editor.selection = new vscode.Selection(position, position);

    const expectDefinition = async color => {
        const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, position);
        assert.equal(definitions?.length, 1);
        assert.equal(definitions[0].uri.fsPath, uri.fsPath);
        assert.equal(doc.lineAt(definitions[0].range.start.line).text.trim(),
            `float4 MaterialTint() { return float4(${color}); }`);
    };
    const keywordAction = async (keyword, enable) => {
        const offset = pragmaStart + pragma.indexOf(keyword);
        assert.ok(pragma.indexOf(keyword) >= 0);
        const token = doc.positionAt(offset + 1);
        const range = new vscode.Range(token, token);
        const actionTitle = `${enable ? 'Enable' : 'Disable'} shader keyword '${keyword}'`;
        let choices = [];
        const deadline = Date.now() + 8000;
        do {
            const all = await vscode.commands.executeCommand(
                'vscode.executeCodeActionProvider', uri, range, vscode.CodeActionKind.QuickFix.value);
            choices = (all ?? []).filter(action => action.command?.command === setKeyword);
            const found = choices.find(action => action.title === actionTitle);
            if (found) {
                assert.equal(found.command.arguments[0].keyword, keyword);
                assert.equal(found.command.arguments[0].enable, enable);
                return found.command;
            }
            await delay(80);
        } while (Date.now() < deadline);
        assert.fail(`${actionTitle}; offered: ${choices.map(action => action.title).join(', ')}`);
    };
    const apply = action => vscode.commands.executeCommand(action.command, ...action.arguments);

    const selection = await vscode.commands.executeCommand(selectMaterial, {assetPath: 'Assets/Direct asset.mat'});
    assert.deepEqual(selection, {
        name: 'Direct asset',
        assetPath: 'Assets/Direct asset.mat',
        keywords: ['SELECTED_BLUE', 'SELECTED_RED'],
    });
    // The bridge returns blue first alphabetically. The pragma declares red first.
    await expectDefinition('1, 0, 0, 1');
    await keywordAction('SELECTED_BLUE', false);
    assert.equal(await apply(await keywordAction('SELECTED_RED', false)), true);
    await expectDefinition('0, 0, 1, 1');
    assert.equal(await apply(await keywordAction('SELECTED_RED', true)), true);
    await expectDefinition('1, 0, 0, 1');
    assert.equal(await apply(await keywordAction('SELECTED_BLUE', false)), true);
    await expectDefinition('1, 0, 0, 1');
    assert.equal(await apply(await keywordAction('SELECTED_RED', false)), true);
    await expectDefinition('0, 0, 0, 1');

    assert.equal(doc.isDirty, false);
    assert.equal(readFileSync(uri.fsPath, 'utf8'), source);
    assert.deepEqual(readFileSync(material.fsPath), materialBytes);
    console.log('ADA_CHECK Conflicted Unity Material imported both flags, follows pragma order, and reveals the suppressed keyword when the leader is disabled.');
};
