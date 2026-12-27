const assert = require('node:assert/strict');
const {realpathSync, watch} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

async function until(read, message) {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
        const result = read();
        if (result) return result;
        await delay(50);
    }
    assert.fail(message);
}

exports.run = async () => {
    const root = realpathSync(vscode.workspace.workspaceFolders[0].uri.fsPath);
    const asset = name => vscode.Uri.file(join(root, 'Assets', name));
    const state = vscode.workspace.getConfiguration('unityShaderAda', asset('IncludeKernel.compute'));
    const workspace = vscode.ConfigurationTarget.WorkspaceFolder;
    const previous = state.inspect('compileOnSave')?.workspaceFolderValue;
    const output = uri => vscode.languages.getDiagnostics(uri).filter(item => item.source === 'Unity live compiler');
    const observer = new Set();
    const watcher = watch(join(root, 'Temp/UnityShaderAda/v1/requests'), (_event, name) => {
        if (name && /^[a-f0-9]{32}\.json(?:\.tmp)?$/.test(name)) observer.add(name.split('.')[0]);
    });
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    async function edit(uri, from, to) {
        const editor = await vscode.window.showTextDocument(uri);
        const doc = editor.document;
        const start = doc.getText().indexOf(from);
        assert.ok(start >= 0, from);
        const range = new vscode.Range(doc.positionAt(start), doc.positionAt(start + from.length));
        assert.ok(await editor.edit(edit => edit.replace(range, to)));
        return doc;
    }

    async function expectError(doc, identifier) {
        const diagnostic = await until(() => output(doc.uri).find(issue => issue.message.includes(identifier)), identifier);
        assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
        assert.match(doc.lineAt(diagnostic.range.start.line).text, new RegExp(identifier));
    }

    try {
        await state.update('compileOnSave', false, workspace);
        const compute = asset('IncludeKernel.compute');
        const computeHeader = asset('Includes/KernelValue.hlsl');
        const broken = await edit(computeHeader, '0.5f', 'ADA_MISSING_MANUAL');
        assert.ok(await broken.save());
        const result = await vscode.commands.executeCommand('unityShaderAda.compileComputeKernel', {uri: compute, kernel: 'Read'});
        assert.equal(result?.kernel, 'Read', JSON.stringify(result));
        assert.equal(result.compiled, false, JSON.stringify(result));
        await expectError(broken, 'ADA_MISSING_MANUAL');
        const other = await vscode.commands.executeCommand('unityShaderAda.compileComputeKernel', {uri: compute, kernel: 'Other'});
        assert.equal(other?.kernel, 'Other', JSON.stringify(other));
        assert.equal(other.compiled, true, JSON.stringify(other));
        assert.ok(await (await edit(computeHeader, 'ADA_MISSING_MANUAL', '0.5f')).save());
        const fixed = await vscode.commands.executeCommand('unityShaderAda.compileComputeKernel', {uri: compute, kernel: 'Read'});
        assert.equal(fixed?.compiled, true, JSON.stringify(fixed));
        assert.equal(output(computeHeader).length, 0);

        await state.update('compileOnSave', true, workspace);
        for (const [uri, token] of [
            [asset('Includes/PassValue.hlsl'), 'ADA_MISSING_PASS_INCLUDE'], [computeHeader, 'ADA_MISSING_KERNEL_INCLUDE']
        ]) {
            const doc = await edit(uri, '0.5f', token);
            assert.ok(await doc.save());
            await expectError(doc, token);
            const previousRequests = observer.size;
            assert.ok(await (await edit(uri, token, '0.5f')).save());
            await until(() => observer.size > previousRequests, 'Corrected include did not compile its owner');
            await until(() => output(uri).length === 0, 'Corrected include retained old diagnostics');
        }

        const multi = asset('Includes/MultiValue.hlsl');
        const count = observer.size;
        assert.ok(await (await edit(multi, '0.5f', 'ADA_MISSING_AMBIGUOUS_INCLUDE')).save());
        await delay(1300);
        assert.equal(observer.size, count, 'Ambiguous include must not compile an arbitrary owner');
        const selected = await vscode.commands.executeCommand('unityShaderAda.selectPassContext', {
            id: join(root, 'Assets/IncludeMulti.compute') + '#compute:Second'
        });
        assert.equal(selected, true);
        const doc = await edit(multi, 'ADA_MISSING_AMBIGUOUS_INCLUDE', 'ADA_MISSING_SELECTED_INCLUDE');
        assert.ok(await doc.save());
        await expectError(doc, 'ADA_MISSING_SELECTED_INCLUDE');
        assert.ok(await (await edit(multi, 'ADA_MISSING_SELECTED_INCLUDE', '0.5f')).save());
        await until(() => output(multi).length === 0, 'Selected include retained old diagnostics');
        console.log('ADA_CHECK manual Compute and automatic shared include Pass/Kernel compilation with physical diagnostics');
    } finally {
        watcher.close();
        await state.update('compileOnSave', previous, workspace);
    }
};
