const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');

const extensionId = 'nodegetout.unity-shader-ada';
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    assert.ok(root);
    const uri = vscode.Uri.joinPath(root, 'Assets/PlanarReflection/PlanarReflectionTest.shader');
    const before = hash(uri.fsPath);

    try {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
        assert.equal(doc.languageId, 'shaderlab');
        const extension = vscode.extensions.getExtension(extensionId);
        assert.ok(extension);
        await extension.activate();
        assert.ok(extension.isActive);

        const activeExternal = vscode.extensions.all.filter(candidate =>
            candidate.isActive && candidate.id !== extensionId && !candidate.packageJSON.isBuiltin &&
            candidate.extensionUri.fsPath.includes('/extensions/') &&
            !candidate.extensionUri.fsPath.includes('/Resources/app/extensions/'));
        assert.deepEqual(activeExternal.map(candidate => candidate.id), []);

        const source = doc.getText();
        async function candidates(anchor, withinAnchor = 0) {
            const start = source.indexOf(anchor);
            assert.ok(start >= 0, 'Missing fixture anchor: ' + anchor);
            const results = await vscode.commands.executeCommand(
                'vscode.executeCompletionItemProvider', uri, doc.positionAt(start + withinAnchor));
            return new Map(results.items.map(item => [
                typeof item.label === 'string' ? item.label : item.label.label, item
            ]));
        }

        const entry = await candidates('#pragma vertex vert', '#pragma vertex '.length);
        assert.equal(entry.get('vert')?.kind, vscode.CompletionItemKind.Function, 'vertex entry candidate');
        assert.ok(!entry.has('_ReflectionTex'), 'variables cannot be entry functions');

        const expression = await candidates('return lerp(');
        for (const name of ['_ReflectionTex', '_ReflectionIntensity', 'screenUV', 'reflection', 'col', 'i']) {
            assert.equal(expression.get(name)?.kind, vscode.CompletionItemKind.Variable, name);
        }
        for (const name of ['vert', 'frag']) {
            assert.equal(expression.get(name)?.kind, vscode.CompletionItemKind.Function, name);
        }
        for (const name of ['v', 'o']) assert.ok(!expression.has(name), name + ' is scoped to vert');
        assert.ok(!doc.isDirty);
        console.log('ADA_CHECK', extension.packageJSON.version, 'source symbols and entry completion passed');
    } finally {
        assert.equal(hash(uri.fsPath), before);
        console.log('ADA_CHECK unchanged', before);
    }
};
