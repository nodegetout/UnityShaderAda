const assert = require('node:assert/strict');
const vscode = require('vscode');

const delimiter = 'shader-delimiter';
const spelling = 'unity-shader-spelling';

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const open = (project, name) => vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(root, project, 'Assets', name + '.shader'));
    const unrelated = await open('BuiltIn', 'Unrelated');
    const local = await open('Urp', 'LocallyDefined');
    const balanced = await open('BuiltIn', 'Balanced');
    const bracket = await open('BuiltIn', 'Unbalanced');
    const typo = await open('Urp', 'Spelling');

    const byCode = (doc, code) => vscode.languages.getDiagnostics(doc.uri).filter(item => item.code === code);
    async function waitFor(doc, code) {
        for (let i = 0; i < 100; i++) {
            const matches = byCode(doc, code);
            if (matches.length) return matches;
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert.fail('Missing ' + code + ' diagnostic in ' + doc.fileName);
    }

    await vscode.window.showTextDocument(bracket);
    const mismatches = await waitFor(bracket, delimiter);
    const brokenOffset = bracket.getText().indexOf('2.0]') + '2.0'.length;
    const mismatchedSpan = new vscode.Range(bracket.positionAt(brokenOffset), bracket.positionAt(brokenOffset + 1));
    assert.ok(mismatches.some(item => item.range.isEqual(mismatchedSpan) && bracket.getText(item.range) === ']'));

    await vscode.window.showTextDocument(typo);
    const typos = await waitFor(typo, spelling);
    assert.equal(typos.length, 1);
    assert.equal(typo.getText(typos[0].range), 'GetMainLigth');
    assert.match(typos[0].message, /\bGetMainLight\b/);
    const actions = await vscode.commands.executeCommand('vscode.executeCodeActionProvider',
        typo.uri, typos[0].range, vscode.CodeActionKind.QuickFix.value);
    const fix = actions.find(action => action.title === 'Replace with GetMainLight');
    assert.ok(fix?.edit, 'A spelling hint should offer a text edit');
    const original = typo.getText();
    assert.ok(await vscode.workspace.applyEdit(fix.edit));
    assert.equal(typo.getText(), original.replace('GetMainLigth', 'GetMainLight'));

    assert.deepEqual(byCode(unrelated, spelling), []);
    assert.deepEqual(byCode(local, spelling), []);
    assert.deepEqual(byCode(balanced, delimiter), []);
    assert.deepEqual(byCode(balanced, spelling), []);
    console.log('ADA_CHECK ShaderLab delimiter location and URP-specific spelling with local and built-in controls');
};
