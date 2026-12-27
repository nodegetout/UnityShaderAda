const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');


function on(doc, lineAnchor, token, inside = 1) {
    const matches = doc.getText().split(/\r?\n/).map((text, line) => ({text, line}))
        .filter(({text}) => text.includes(lineAnchor));
    assert.equal(matches.length, 1, lineAnchor);
    const {text, line} = matches[0];
    const offset = text.indexOf(token);
    assert.ok(offset >= 0, token);
    return new vscode.Position(line, offset + inside);
}

async function request(provider, doc, position, expected, ...args) {
    for (let attempt = 0; attempt < 16; attempt++) {
        try {
            const result = await vscode.commands.executeCommand(provider, doc.uri, position, ...args);
            if (expected(result) || attempt === 15) return result;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled || attempt === 15)
                throw new Error(provider + ' at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
        }
        await delay(125);
    }
}

function tokenRange(doc, anchor, token) {
    const position = on(doc, anchor, token, 0);
    return new vscode.Range(position, position.translate(0, token.length));
}

function locationKey(uri, range) {
    return JSON.stringify([realpathSync(uri.fsPath), range.start.line, range.start.character,
        range.end.line, range.end.character]);
}

function siteKey({doc, range}) {
    return locationKey(doc.uri, range);
}

async function assertDefinition(use, declaration) {
    const {doc, range} = use;
    const results = await request('vscode.executeDefinitionProvider', doc, range.start.translate(0, 1),
        locations => locations?.length === 1 && locationKey(locations[0].uri, locations[0].range) === siteKey(declaration));
    assert.deepEqual(results?.map(location => locationKey(location.uri, location.range)),
        [siteKey(declaration)], doc.lineAt(range.start.line).text);
}

async function assertReferences(declaration, uses) {
    const {doc, range} = declaration;
    const expected = uses.map(siteKey).sort();
    const others = results => results?.map(location => locationKey(location.uri, location.range))
        .filter(key => key !== siteKey(declaration)).sort();
    const results = await request('vscode.executeReferenceProvider', doc, range.start.translate(0, 1),
        locations => JSON.stringify(others(locations)) === JSON.stringify(expected));
    assert.deepEqual(others(results), expected, doc.getText(range));
}

async function renameAndCheck(from, allSites, replacement, docs) {
    const {doc, range} = from;
    const capture = docs.map(item => [item, item.getText()]);
    const edit = await request('vscode.executeDocumentRenameProvider', doc, range.start.translate(0, 1),
        result => Boolean(result?.size), replacement);
    assert.ok(edit, 'Rename action for ' + doc.getText(range));
    assert.deepEqual(edit.entries().flatMap(([uri, edits]) =>
        edits.map(change => locationKey(uri, change.range))).sort(), allSites.map(siteKey).sort());
    for (const [, edits] of edit.entries())
        for (const change of edits) assert.equal(change.newText, replacement);
    const expected = capture.map(([item, source]) => {
        const sites = allSites.filter(site => site.doc === item).map(({range: occurrence}) =>
            [item.offsetAt(occurrence.start), item.offsetAt(occurrence.end)]);
        for (const [start, end] of sites.sort((a, b) => b[0] - a[0]))
            source = source.slice(0, start) + replacement + source.slice(end);
        return [item, source];
    });
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    for (const [item, source] of expected) assert.equal(item.getText(), source, item.fileName);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, header, rejected] = await Promise.all(
        ['NamespaceFallback.shader', 'NamespaceFallback.compute', 'NamespaceFallback.hlsl', 'RejectedArity.hlsl'].map(open));
    const docs = [shader, compute, header, rejected];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.window.showTextDocument(header);

    function site(doc, anchor, token = 'Shade') {
        return {doc, range: tokenRange(doc, anchor, token)};
    }

    async function assertSignature(use, parameter) {
        const {doc, range} = use;
        const line = doc.lineAt(range.end.line).text;
        const closing = line.indexOf(')', range.end.character);
        assert.ok(closing > range.end.character, line);
        const caret = new vscode.Position(range.end.line, closing);
        const expected = help => help?.signatures[help.activeSignature]?.label.includes('(' + parameter + ')');
        const signature = await request('vscode.executeSignatureHelpProvider', doc, caret, expected);
        assert.ok(expected(signature), line + ': ' + JSON.stringify(signature));
        assert.equal(signature.signatures.length, 1, line);
        assert.equal(signature.activeParameter, 0, line);
    }

    const rejectedRoot = site(rejected, 'float ProbeShade(float rootValue)', 'ProbeShade');
    const absolute = site(rejected, 'float validAbsolute = ::A::B::ProbeShade(1.0f);', 'ProbeShade');
    const relativeWrongArity = site(rejected, 'float invalidRelative = A::B::ProbeShade(1.0f);', 'ProbeShade');
    await vscode.window.showTextDocument(rejected);
    await assertDefinition(absolute, rejectedRoot);
    await assertSignature(absolute, 'float rootValue');
    await assertReferences(rejectedRoot, [absolute]);

    const invalidCaret = relativeWrongArity.range.start.translate(0, 1);
    const unresolved = await request('vscode.executeDefinitionProvider', rejected, invalidCaret, () => true);
    assert.equal(unresolved?.length ?? 0, 0, 'An inner declaration with wrong arity blocks root fallback');
    let invalidEdit;
    try {
        invalidEdit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
            rejected.uri, invalidCaret, 'WrongRename');
    } catch (error) {
        if (!/rename|ambiguous|symbol/i.test(error?.message ?? '')) throw error;
    }
    assert.ok(!invalidEdit || invalidEdit.size === 0, 'A wrong-arity relative call must not rename the root');

    const rootShade = site(header, 'ROOT_DECL');
    const localShade = site(header, 'LOCAL_DECL');
    const rootUses = [
        site(shader, 'SHADER_ROOT'), site(compute, 'COMPUTE_ROOT'),
        site(header, 'MISSING_NESTED'), site(header, 'MISSING_MEMBER'), site(header, 'ROOT_CALL')
    ];
    const localUses = [site(header, 'LOCAL_CALL')];

    for (const [declaration, uses, parameter] of [
        [rootShade, rootUses, 'float rootValue'], [localShade, localUses, 'float localValue']
    ]) {
        for (const use of uses) {
            await assertDefinition(use, declaration);
            await assertSignature(use, parameter);
        }
        await assertReferences(declaration, uses);
    }

    await renameAndCheck(rootUses[0], [rootShade, ...rootUses], 'RootShade', docs);
    const currentLocal = site(header, 'LOCAL_DECL');
    const localRelative = site(header, 'LOCAL_CALL');
    await assertDefinition(localRelative, currentLocal);
    await renameAndCheck(localRelative, [currentLocal, localRelative], 'LocalShade', docs);
    for (const doc of [shader, compute, header]) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    assert.equal(rejected.isDirty, false);
    console.log('ADA_CHECK scoped HLSL fallback and absolute lookup, wrong-arity guard, and exact root/local rename');
};
