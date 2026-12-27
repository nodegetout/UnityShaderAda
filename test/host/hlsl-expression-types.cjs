const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const assignment = 'hlsl-assignment-shape';
const arithmetic = 'hlsl-arithmetic-shape';
const condition = 'hlsl-condition-shape';
const codes = new Set([assignment, arithmetic, condition]);

function exactRange(doc, surrounding, token) {
    const source = doc.getText();
    const anchor = source.indexOf(surrounding);
    const within = surrounding.indexOf(token);
    assert.ok(anchor !== -1 && within !== -1, surrounding);
    assert.equal(source.indexOf(surrounding, anchor + surrounding.length), -1, 'Ambiguous anchor ' + surrounding);
    const begin = anchor + within;
    return new vscode.Range(doc.positionAt(begin), doc.positionAt(begin + token.length));
}

const diagnosticKey = (code, {start, end}) => [code, start.line, start.character, end.line, end.character].join(':');

async function expect(doc, cases) {
    const expected = cases.map(([code, anchor, highlighted]) =>
        diagnosticKey(code, exactRange(doc, anchor, highlighted))).sort();
    const receive = () => vscode.languages.getDiagnostics(doc.uri).filter(issue => codes.has(issue.code));
    const keys = issues => issues.map(issue => diagnosticKey(issue.code, issue.range)).sort();
    const deadline = Date.now() + 9000;
    let issues;
    do {
        issues = receive();
        if (JSON.stringify(keys(issues)) === JSON.stringify(expected)) break;
        await delay(80);
    } while (Date.now() < deadline);
    assert.deepEqual(keys(issues), expected, doc.fileName);
    for (const issue of issues)
        assert.equal(issue.severity, vscode.DiagnosticSeverity.Warning, issue.message);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name + '.shader'));
    const cleanNames = [
        'Control', 'VectorTruncateInit', 'VectorTruncateAssign', 'VectorScalarInit',
        'VectorScalarAdd', 'MatrixScalarInit', 'VectorMismatchedAdd', 'MatrixDifferentRowsAdd',
        'MatrixDifferentColumnsAdd', 'ConditionalVector', 'ConditionalMatrix',
        'ScalarConditions', 'VectorReductionConditions'
    ];
    const negatives = [
        ['VectorGrowInit', assignment, 'float4 wider = v;', 'v'],
        ['VectorGrowAssign', assignment, 'wider = v;', 'v'],
        ['MatrixCrossedShapeAdd', arithmetic, 'sum = a + b;', '+'],
        ['IfVector', condition, 'if (v)', 'v'],
        ['WhileVector', condition, 'while (v)', 'v'],
        ['IfMatrix', condition, 'if (v)', 'v'],
        ['WhileMatrix', condition, 'while (v)', 'v']
    ];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const clean = await Promise.all(cleanNames.map(open));
    const bad = await Promise.all(negatives.map(async ([name, ...expected]) => [await open(name), expected]));
    const live = await open('ShapeLiveMacros');
    const originals = [...clean, ...bad.map(([doc]) => doc), live].map(doc => [doc, readFileSync(doc.uri.fsPath)]);

    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, expected] of bad) {
        await vscode.window.showTextDocument(doc);
        await expect(doc, [expected]);
    }

    const editor = await vscode.window.showTextDocument(live);
    const stable = [assignment, 'float4 stable = shortVector;', 'shortVector'];
    const conditional = [assignment, 'float4 conditional = shortVector;', 'shortVector'];
    const marker = exactRange(live, '//! ADA_LEVEL:1', 'ADA_LEVEL:1');
    await expect(live, [stable]);
    try {
        assert.equal(await editor.edit(builder => builder.replace(marker, 'ADA_LEVEL:2')), true);
        assert.equal(live.isDirty, true);
        assert.deepEqual(readFileSync(live.uri.fsPath), originals.at(-1)[1]);
        await expect(live, [stable, conditional]);
    } finally {
        if (live.getText(marker) === 'ADA_LEVEL:2') {
            assert.equal(await editor.edit(builder => builder.replace(marker, 'ADA_LEVEL:1')), true);
            assert.equal(await live.save(), true);
        }
    }
    await expect(live, [stable]);

    for (const doc of clean) await expect(doc, []);
    for (const [doc, original] of originals) {
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK exact expression shape warnings, native legal controls, and live unsaved diagnostic refresh');
};
