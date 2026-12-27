const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const unknown = 'hlsl-unknown-member';
const swizzle = 'hlsl-invalid-swizzle';
const width = 'hlsl-assignment-shape';
const codes = new Set([unknown, swizzle, width]);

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
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name + '.shader'));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const clean = await Promise.all([
        'AliasReceiver', 'NestedAliasMembers', 'ReturnedAliasMembers', 'AliasVectorSwizzle',
        'NestedAliasVectorSwizzle', 'AliasNumericPromotion'
    ].map(open));
    const negatives = [
        ['UnknownAliasedField', unknown, 'leaf.missingTone', 'missingTone'],
        ['UnknownNestedAliasedField', unknown, 'leaf.missingTone', 'missingTone'],
        ['UnknownAliasedFieldUtf16', unknown, 'leaf.missingTone', 'missingTone'],
        ['AliasVectorOutOfRange', swizzle, 'channels.z', 'z'],
        ['NestedAliasVectorOutOfRange', swizzle, 'channels.z', 'z'],
        ['AliasVectorMixedSwizzle', swizzle, 'channels.xg.x', 'xg'],
        ['AliasVectorRepeatedWrite', swizzle, 'channels.xx =', 'xx'],
        ['AliasVectorWideInit', width, 'wide = channels;', 'channels']
    ];
    const bad = await Promise.all(negatives.map(async ([name, ...expected]) => [await open(name), expected]));
    const header = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'AliasTypes.hlsl'));
    const originals = [...clean, ...bad.map(([doc]) => doc), header].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);

    for (const [doc, anchor] of [
        [clean[1], 'payload.branch.leaf.tone;'], [clean[2], 'MakePayload().branch.leaf.tone;']
    ]) {
        await vscode.window.showTextDocument(doc);
        const tone = tokenRange(doc, anchor, 'tone');
        const items = await complete(doc, tone.start.translate(0, 2), ['tone']);
        const item = items.find(candidate => label(candidate) === 'tone');
        const range = item.range instanceof vscode.Range ? item.range : item.range?.replacing;
        assert.ok(range?.isEqual(tone), 'Replace the entire terminal field name in ' + anchor);
    }

    for (const [doc, anchor, selector] of [
        [clean[3], 'channels.yx.', 'yx'], [clean[4], 'channels.y;', 'y']
    ]) {
        await vscode.window.showTextDocument(doc);
        const caret = tokenRange(doc, anchor, selector).start;
        await complete(doc, caret, ['x', 'y', 'r', 'g'], ['z', 'w', 'b', 'a']);
    }

    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, expected] of bad) {
        await vscode.window.showTextDocument(doc);
        await expectDiagnostics(doc, [expected]);
    }
    for (const doc of clean) await expectDiagnostics(doc, []);
    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK aliased member and swizzle completion, exact shape and member diagnostics, and unchanged source');
};
