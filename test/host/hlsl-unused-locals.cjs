const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const diagnosticCode = 'hlsl-unused-local';
const fixTitle = name => "Remove unused local '" + name + "'";

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('SourceDiagnostics.shader');
    const include = await open('UnusedLocals.hlsl');
    const compute = await open('ComputeDiagnostics.compute');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const hints = doc => vscode.languages.getDiagnostics(doc.uri).filter(item => item.code === diagnosticCode);
    async function expectHints(doc, expected) {
        await vscode.window.showTextDocument(doc);
        const end = Date.now() + 10000;
        while (!hints(doc).length && Date.now() < end) await delay(75);
        const matches = hints(doc);
        assert.deepEqual(matches.map(item => doc.getText(item.range)).sort(), Object.keys(expected).sort(), doc.fileName);
        for (const item of matches) {
            const name = doc.getText(item.range);
            const declaration = expected[name];
            const offset = doc.getText().indexOf(declaration);
            assert.ok(offset >= 0, declaration);
            const start = offset + declaration.indexOf(name);
            assert.ok(item.range.isEqual(new vscode.Range(doc.positionAt(start), doc.positionAt(start + name.length))));
            assert.equal(item.severity, vscode.DiagnosticSeverity.Hint);
            assert.ok(item.tags?.includes(vscode.DiagnosticTag.Unnecessary), name);
        }
        return new Map(matches.map(item => [doc.getText(item.range), item.range]));
    }
    async function actions(doc, range) {
        return (await vscode.commands.executeCommand(
            'vscode.executeCodeActionProvider', doc.uri, range, vscode.CodeActionKind.QuickFix.value)) ?? [];
    }

    await expectHints(shader, {unusedInShader: 'float unusedInShader = 1.0;'});
    await expectHints(compute, {unusedInCompute: 'uint unusedInCompute = 1;'});
    const found = await expectHints(include, {
        removeMe: 'float removeMe = 1.0;',
        neverRead: 'float neverRead = input;',
        trigger: 'float trigger = Bump(kept);',
    });
    for (const name of ['neverRead', 'trigger']) {
        assert.ok(!(await actions(include, found.get(name))).some(action => action.title === fixTitle(name)),
            'A declaration with writes or side effects must not offer removal: ' + name);
    }
    const fix = (await actions(include, found.get('removeMe'))).find(action => action.title === fixTitle('removeMe'));
    assert.ok(fix?.edit, 'Expected a removal edit for a pure unused declaration');
    const original = include.getText();
    const removedLine = '    float removeMe = 1.0;\n';
    assert.ok(original.includes(removedLine));
    assert.ok(await vscode.workspace.applyEdit(fix.edit));
    assert.equal(include.getText(), original.replace(removedLine, ''));
    assert.ok(await include.save());
    assert.equal(readFileSync(include.uri.fsPath, 'utf8'), include.getText());
    console.log('ADA_CHECK unused HLSL locals in Shader, include and Compute, exact hint ranges and safe persisted Quick Fix');
};
