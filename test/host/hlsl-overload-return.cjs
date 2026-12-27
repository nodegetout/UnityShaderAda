const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const mismatch = 'hlsl-no-matching-overload';
const ambiguity = 'hlsl-ambiguous-overload';
const codes = new Set([mismatch, ambiguity, 'hlsl-unknown-member', 'hlsl-invalid-swizzle']);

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
    const header = await open('ReturnTypes.hlsl');
    const uncertain = await open('UncertainOverloads.hlsl');
    const clean = [uncertain];
    const fieldCases = [
        ['ExactScalarMember', 'Scope::Build(1.0f).scalarTone', 'scalarTone'],
        ['ExactVectorMember', 'Scope::Build(float2(1, 2)).vectorTone', 'vectorTone'],
        ['QualifiedSiblingMember', 'Other::Build(float2(1, 2)).scalarTone', 'scalarTone'],
        ['ConvertedUniqueMember', 'Scope::Convert(int2(1, 2)).vectorTone', 'vectorTone'],
        ['OutputWritableMember', 'Scope::ReadOutput(value).outputTone', 'outputTone'],
        ['OutputWritableSwizzleMember', 'Scope::ReadOutput(value.yz).outputTone', 'outputTone'],
        ['OutputLiteralFallsBack', 'Scope::ReadOutput(float2(1, 2)).scalarTone', 'scalarTone']
    ];
    const fields = ['scalarTone', 'vectorTone', 'outputTone'];
    for (const [name, anchor, field] of fieldCases) {
        const doc = await open(name + '.shader');
        clean.push(doc);
        await vscode.window.showTextDocument(doc);
        const range = tokenRange(doc, anchor, field);
        const choices = await complete(doc, range.start.translate(0, 2), [field], fields.filter(name => name !== field));
        const match = choices.find(item => label(item) === field);
        const replacement = match.range instanceof vscode.Range ? match.range : match.range?.replacing;
        assert.ok(replacement?.isEqual(range), 'Replace the full terminal field token for ' + anchor);
    }

    for (const [name, call, token, expected, excluded] of [
        ['ExactVectorWideSwizzle', 'Scope::Shape(float2(1, 2)).z', 'z', ['x', 'y', 'z', 'w'], []],
        ['ExactVectorNarrowSwizzle', 'Scope::Shape(1.0f).y', 'y', ['x', 'y', 'r', 'g'], ['z', 'w', 'b', 'a']]
    ]) {
        const doc = await open(name + '.shader');
        clean.push(doc);
        await vscode.window.showTextDocument(doc);
        await complete(doc, tokenRange(doc, call, token).start, expected, excluded);
    }

    const negatives = [
        ['CrossedAmbiguity', ambiguity, 'Pair(1.0f, 2.0f)', 'Pair'],
        ['AliasAmbiguity', ambiguity, 'AliasCase(1.0f)', 'AliasCase'],
        ['WrongArity', mismatch, 'Scope::Build()', 'Scope::Build()'],
        ['WidenVectorNoMatch', mismatch, 'Widen(float2(1, 2))', 'float2(1, 2)'],
        ['WidenMatrixNoMatch', mismatch, 'WidenMatrix((float2x2)1.0f)', '(float2x2)1.0f'],
        ['WrongFieldAfterExactCall', 'hlsl-unknown-member', 'Scope::Build(1.0f).vectorTone', 'vectorTone'],
        ['OutOfRangeAfterExactCall', 'hlsl-invalid-swizzle', 'Scope::Shape(1.0f).z', 'z']
    ];
    const bad = await Promise.all(negatives.map(async ([name, ...expected]) =>
        [await open(name + '.shader'), expected]));
    const originals = [...clean, ...bad.map(([doc]) => doc), header].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);

    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, expected] of bad) {
        await vscode.window.showTextDocument(doc);
        if (expected[2] === 'Pair(1.0f, 2.0f)') {
            const position = tokenRange(doc, expected[2], 'Pair').start;
            assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi: 'metal'}, {
                uri: doc.uri.toString(), version: doc.version, position
            }), true);
        }
        await expectDiagnostics(doc, [expected]);
    }
    for (const doc of clean) await expectDiagnostics(doc, []);
    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK overload-selected struct and vector returns, exact ambiguity and mismatch diagnostics, and conservative unknowns');
};
