const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'Preprocessor.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const source = doc.getText();

    async function candidates(anchor, advance) {
        const start = source.indexOf(anchor);
        assert.ok(start >= 0, anchor);
        const response = await vscode.commands.executeCommand(
            'vscode.executeCompletionItemProvider', uri, doc.positionAt(start + advance));
        return new Map(response.items.map(item => [item.label, item]));
    }

    const condition = await candidates('#if defined(EFFECT_ON)', '#if defined('.length);
    assert.equal(condition.get('ROOT_MACRO')?.kind, vscode.CompletionItemKind.Constant);
    assert.equal(condition.get('LOCAL_FN')?.kind, vscode.CompletionItemKind.Constant);
    assert.equal(condition.get('EFFECT_ON')?.detail, 'Unity shader keyword');
    for (const name of ['REMOVED', 'BRANCH_ONLY', 'OTHER_PASS', 'OTHER_MACRO', 'local', 'frag']) {
        assert.ok(!condition.has(name), name);
    }
    const expression = await candidates('return local;', 'return '.length);
    assert.equal(expression.get('local')?.kind, vscode.CompletionItemKind.Variable);
    assert.equal(expression.get('EFFECT_ON')?.detail, 'Unity shader keyword');
    assert.equal(expression.get('LOCAL_FN')?.detail, 'HLSL macro');
    const comment = await candidates('// ROOT_MACRO', '// '.length);
    assert.ok(![...comment.values()].some(item => ['HLSL macro', 'Unity shader keyword'].includes(item.detail)));
    assert.equal(doc.isDirty, false);
    console.log('ADA_CHECK macros and shader keywords passed');
};
