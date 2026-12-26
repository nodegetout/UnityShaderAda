const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const compute = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'KernelContext.compute'));
    const editor = await vscode.window.showTextDocument(compute);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();

    const calls = 'KernelValue() + FeatureValue()';
    const position = (entry, call) => {
        const body = compute.getText().indexOf('void ' + entry);
        assert.ok(body >= 0);
        const offset = compute.getText().indexOf(calls, body);
        assert.ok(offset >= 0);
        return compute.positionAt(offset + calls.indexOf(call) + 1);
    };
    const definition = async (entry, call, expected) => {
        const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', compute.uri, position(entry, call));
        assert.equal(locations?.length, 1, call);
        assert.equal(locations[0].uri.fsPath, compute.uri.fsPath);
        assert.equal(compute.lineAt(locations[0].range.start.line).text, `float ${call}() { return ${expected}; }`);
    };
    const macros = async entry => {
        const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider',
            compute.uri, position(entry, 'KernelValue'));
        return result.items.filter(item => item.detail === 'HLSL macro').map(item => item.label);
    };
    const selectKernel = name => vscode.commands.executeCommand('unityShaderAda.selectComputeKernel', {name});
    const groupId = JSON.stringify(['multi_compile_local', ['FEATURE_ON'], true]);
    const selectFeature = keyword => vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword});
    const moveCursor = entry => {
        const cursor = position(entry, 'FeatureValue');
        editor.selection = new vscode.Selection(cursor, cursor);
    };

    moveCursor('KernelA');
    assert.equal(await selectKernel('KernelA'), true);
    await definition('KernelA', 'KernelValue', 1);
    await definition('KernelA', 'FeatureValue', 5);
    const [selected, excluded] = ['KERNEL_A', 'KERNEL_B'];
    const a = await macros('KernelA');
    assert.ok(a.includes(selected) && !a.includes(excluded), JSON.stringify(a));

    assert.equal(await selectFeature('FEATURE_ON'), true);
    await definition('KernelA', 'FeatureValue', 4);
    const combinations = await vscode.commands.executeCommand('unityShaderAda.showVariantCombinations');
    assert.equal(combinations?.declarationProduct, '2');

    assert.equal(await selectKernel('Missing'), false);
    await definition('KernelA', 'KernelValue', 1);
    await definition('KernelA', 'FeatureValue', 4);
    assert.equal(await selectKernel('KernelB'), true);
    moveCursor('KernelB');
    await definition('KernelB', 'KernelValue', 2);
    await definition('KernelB', 'FeatureValue', 5);
    const b = await macros('KernelB');
    assert.ok(b.includes(excluded) && !b.includes(selected), JSON.stringify(b));
    assert.equal(await selectFeature(''), true);

    assert.equal(await selectKernel('KernelA'), true);
    moveCursor('KernelA');
    await definition('KernelA', 'KernelValue', 1);
    await definition('KernelA', 'FeatureValue', 4);
    assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {stage: 'vertex'}), false);
    assert.equal(await selectKernel(undefined), true);
    const all = await macros('KernelA');
    assert.ok(!all.includes(selected) && !all.includes(excluded), JSON.stringify(all));
    console.log('PASS: compute kernel macros, numeric values, distinct variant selections, and F12.');
};
