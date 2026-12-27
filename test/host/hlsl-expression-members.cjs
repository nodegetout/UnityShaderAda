const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const arithmetic = 'hlsl-arithmetic-shape';
const condition = 'hlsl-condition-shape';
const assignment = 'hlsl-assignment-shape';
const index = 'hlsl-invalid-index';
const codes = new Set([arithmetic, condition, assignment, index, 'hlsl-unknown-member', 'hlsl-invalid-swizzle']);

function tokenRange(doc, anchor, token) {
    const text = doc.getText();
    const base = text.indexOf(anchor);
    assert.ok(base >= 0, anchor);
    assert.equal(text.indexOf(anchor, base + anchor.length), -1, 'Ambiguous anchor: ' + anchor);
    const suffix = anchor.indexOf(token);
    assert.ok(suffix >= 0, token);
    const start = base + suffix;
    return new vscode.Range(doc.positionAt(start), doc.positionAt(start + token.length));
}

const key = (code, range) => [code, range.start.line, range.start.character, range.end.line, range.end.character].join(':');

async function expectDiagnostics(doc, cases) {
    const expected = cases.map(([code, anchor, token]) => key(code, tokenRange(doc, anchor, token))).sort();
    const deadline = Date.now() + 9000;
    let actual;
    do {
        actual = vscode.languages.getDiagnostics(doc.uri).filter(issue => codes.has(issue.code))
            .map(issue => key(issue.code, issue.range)).sort();
        if (JSON.stringify(actual) === JSON.stringify(expected)) break;
        await delay(80);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected, doc.fileName);
}

function label(item) {
    return typeof item.label === 'string' ? item.label : item.label.label;
}

async function complete(doc, caret, expected, excluded = []) {
    const deadline = Date.now() + 8000;
    let result;
    do {
        try {
            result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, caret);
            const names = new Set(result?.items.map(label));
            if (expected.every(name => names.has(name)) && excluded.every(name => !names.has(name))) break;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled) throw error;
        }
        await delay(90);
    } while (Date.now() < deadline);
    const names = result?.items.map(label) ?? [];
    for (const name of expected) assert.ok(names.includes(name), doc.fileName + ' needs completion for ' + name);
    for (const name of excluded) assert.ok(!names.includes(name), doc.fileName + ' unexpectedly completed ' + name);
    return result.items;
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const clean = await Promise.all(
        ['UncertainExpressions.hlsl', 'FloatArrayIndex.shader', 'FloatVectorIndex.shader', 'FloatMatrixIndex.shader'].map(open));
    const shortChannels = ['x', 'y', 'r', 'g'];
    const unavailableChannels = ['z', 'w', 'b', 'a'];
    const cases = [
        ['ArithmeticMember', '.x; // PROBE', 'x', shortChannels, unavailableChannels],
        ['VectorArithmeticMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['MatrixArithmeticRowMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['MatrixBroadcastRowMember', '.x; // PROBE', 'x', shortChannels, unavailableChannels],
        ['ScalarConditionalMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['ScalarConditionalBroadcastMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['VectorConditionalMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['MatrixConditionalRowMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['ArrayIndexMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
        ['StructArrayIndexMember', 'values[1].lanes.y; // PROBE', 'lanes', ['lanes'], []],
        ['VectorIndexMember', '.y; // PROBE', 'y', ['x', 'y', 'z'], ['w']],
        ['MatrixIndexMember', '.y; // PROBE', 'y', shortChannels, unavailableChannels],
    ];
    for (const [name, anchor, selector, expected, excluded] of cases) {
        const doc = await open(name + '.shader');
        clean.push(doc);
        await vscode.window.showTextDocument(doc);
        const range = tokenRange(doc, anchor, selector);
        const position = selector.length > 1 ? range.start.translate(0, 2) : range.start;
        const items = await complete(doc, position, expected, excluded);
        const selected = items.find(item => label(item) === selector);
        const replacement = selected.range instanceof vscode.Range ? selected.range : selected.range?.replacing;
        assert.ok(replacement?.isEqual(range), 'Replace the full selector of ' + name);
    }

    const negatives = [
        ['NegativeArithmeticSwizzle', 'hlsl-invalid-swizzle', ').z; // PROBE', 'z'],
        ['NegativeMatrixRowSwizzle', 'hlsl-invalid-swizzle', '[1].z; // PROBE', 'z'],
        ['CrossedMatrixArithmetic', arithmetic, '(a + b)', '+'],
        ['InvalidVectorCondition', condition, 'if (v)', 'v'],
        ['InvalidMatrixCondition', condition, 'if (m)', 'm'],
        ['MismatchedVectorTernary', condition, '(bool3(true, false, true) ?', 'bool3(true, false, true)'],
        ['VectorArrayIndex', index, '[int2(0, 1)]', 'int2(0, 1)'],
        ['VectorVectorIndex', index, '[int2(0, 1)]', 'int2(0, 1)'],
        ['VectorMatrixIndex', index, '[int2(0, 1)]', 'int2(0, 1)'],
        ['ScalarIndex', index, 'value[0]', '0'],
        ['ScalarOutOfBoundsIndex', index, 'value[1]', '1'],
        ['OutOfBoundsArray', index, 'return values[2]', '2'],
        ['OutOfBoundsVector', index, 'v[2]', '2'],
        ['OutOfBoundsMatrix', index, 'm[2]', '2'],
        ['NegativeArrayIndex', index, 'values[-1]', '-1'],
    ];
    const negativeDocs = await Promise.all(negatives.map(async ([name, ...expected]) =>
        [await open(name + '.shader'), expected]));
    const header = await open('ExpressionTypes.hlsl');
    const originals = [...clean, ...negativeDocs.map(([doc]) => doc), header]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, expected] of negativeDocs) {
        await vscode.window.showTextDocument(doc);
        await expectDiagnostics(doc, [expected]);
    }
    for (const doc of clean) await expectDiagnostics(doc, []);
    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK expression-result member completion, exact arithmetic/condition/index diagnostics, and conservative unknowns');
};
