const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const diagnosticCode = 'hlsl-unused-assignment';
const initializerTitle = "Remove unused initializer of 'selected'";
const assignmentTitle = "Remove unused assignment to 'selected'";

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const include = await open('UnusedAssignments.hlsl');
    const controls = await open('AssignmentControls.hlsl');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const hints = doc => vscode.languages.getDiagnostics(doc.uri).filter(item => item.code === diagnosticCode);
    const rangeKey = range => [range.start.line, range.start.character, range.end.line, range.end.character].join(':');
    function expectedRange(doc, anchor, name) {
        const offset = doc.getText().indexOf(anchor);
        assert.ok(offset >= 0, anchor);
        const start = offset + anchor.indexOf(name);
        return new vscode.Range(doc.positionAt(start), doc.positionAt(start + name.length));
    }
    async function expectHints(doc, anchors, name) {
        const expected = anchors.map(anchor => expectedRange(doc, anchor, name));
        const ends = Date.now() + 10000;
        let actual;
        while (Date.now() < ends) {
            actual = hints(doc);
            if (actual.length === expected.length &&
                actual.every(hint => expected.some(range => hint.range.isEqual(range)))) break;
            await delay(50);
        }
        assert.deepEqual(actual.map(hint => rangeKey(hint.range)).sort(), expected.map(rangeKey).sort(), doc.getText());
        for (const hint of actual) {
            assert.equal(doc.getText(hint.range), name);
            assert.equal(hint.severity, vscode.DiagnosticSeverity.Hint);
            assert.ok(hint.tags?.includes(vscode.DiagnosticTag.Unnecessary));
        }
        return expected;
    }
    async function fixes(range) {
        return (await vscode.commands.executeCommand(
            'vscode.executeCodeActionProvider', include.uri, range, vscode.CodeActionKind.QuickFix.value)) ?? [];
    }
    async function apply(range, title) {
        const fix = (await fixes(range)).find(action => action.title === title);
        assert.ok(fix?.edit, title);
        assert.ok(await vscode.workspace.applyEdit(fix.edit));
    }

    await vscode.window.showTextDocument(controls);
    await expectHints(controls, ['float control = 0;'], 'control');

    await vscode.window.showTextDocument(include);
    const original = include.getText();
    const initializer = 'float selected = 0.125;';
    const statement = 'selected = 0.375;';
    const sideEffect = 'selected = Bump(kept);';
    const [initializerRange, , callRange] = await expectHints(include, [initializer, statement, sideEffect], 'selected');
    assert.ok(!(await fixes(callRange)).some(action => action.title === assignmentTitle || action.title === initializerTitle),
        'A side-effecting assignment must not receive either removal edit');

    const version = include.version;
    await apply(initializerRange, initializerTitle);
    assert.ok(include.version > version);
    const afterInitializer = original.replace(initializer, 'float selected;');
    assert.equal(include.getText(), afterInitializer);

    const [refreshedStatement] = await expectHints(include, [statement, sideEffect], 'selected');
    await apply(refreshedStatement, assignmentTitle);
    const final = afterInitializer.replace('    ' + statement + '\n', '');
    assert.equal(include.getText(), final);
    await expectHints(include, [sideEffect], 'selected');
    assert.ok(await include.save());
    assert.equal(readFileSync(include.uri.fsPath, 'utf8'), final);
    console.log('ADA_CHECK redundant HLSL initializer and assignment, preserved side effects and conservative control-flow hints');
};
