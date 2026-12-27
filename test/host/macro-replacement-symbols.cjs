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
    const [shader, compute, header, ambiguous] = await Promise.all(
        ['MacroReplacement.shader', 'MacroReplacement.compute', 'MacroReplacement.hlsl',
            'AmbiguousReplacement.compute'].map(open));
    const docs = [shader, compute, header, ambiguous];
    const site = (doc, anchor, token) => ({doc, range: tokenRange(doc, anchor, token)});
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.window.showTextDocument(header);

    const source = site(header, '#define SOURCE 17', 'SOURCE');
    const objectReplacement = site(header, '#define ALIAS SOURCE', 'SOURCE');
    const functionReplacement = site(header, '#define READ_ALIAS() SOURCE', 'SOURCE');
    const aliasDeclaration = site(header, '#define ALIAS SOURCE', 'ALIAS');
    const forward = site(header, '#define FORWARD_ALIAS()', 'FORWARD_ALIAS');
    const read = site(header, '#define READ_ALIAS()', 'READ_ALIAS');
    const forwardedRead = site(header, '#define FORWARD_ALIAS() READ_ALIAS()', 'READ_ALIAS');

    // SOURCE does not exist when either replacement list is declared.
    await assertDefinition(objectReplacement, source);
    await assertDefinition(functionReplacement, source);
    await assertDefinition(forwardedRead, read);
    await assertReferences(source, [objectReplacement, functionReplacement]);
    await assertReferences(read, [forwardedRead]);
    for (const consumer of [shader, compute]) {
        for (const [name, declaration] of [['ALIAS', aliasDeclaration], ['FORWARD_ALIAS', forward]]) {
            const uses = [...consumer.getText().matchAll(new RegExp('\\b' + name + '\\b', 'g'))];
            assert.ok(uses.length, name + ' is used directly by ' + consumer.fileName);
            for (const use of uses) {
                const range = new vscode.Range(consumer.positionAt(use.index), consumer.positionAt(use.index + name.length));
                await assertDefinition({doc: consumer, range}, declaration);
            }
        }
    }

    await vscode.window.showTextDocument(ambiguous);
    const replacement = site(ambiguous, '#define AMBIGUOUS_ALIAS AMBIGUOUS_SOURCE', 'AMBIGUOUS_SOURCE');
    const alias = site(ambiguous, '#define AMBIGUOUS_ALIAS', 'AMBIGUOUS_ALIAS');
    await assertDefinition(site(ambiguous, 'uint EarlierValue()', 'AMBIGUOUS_ALIAS'), alias);
    const argument = replacement.range.start.translate(0, 1);
    const definitions = await request('vscode.executeDefinitionProvider', ambiguous, argument, () => true);
    assert.equal(definitions?.length ?? 0, 0, 'The replacement token binds two different macro declarations');

    for (const {range} of [replacement, site(ambiguous, '#define AMBIGUOUS_SOURCE 3', 'AMBIGUOUS_SOURCE')]) {
        try {
            const edit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
                ambiguous.uri, range.start.translate(0, 1), 'UNSAFE_RENAMED_SOURCE');
            assert.ok(!edit || edit.size === 0, 'Ambiguous replacement must prevent an unsafe rename');
        } catch (error) {
            if (error?.code === 'ERR_ASSERTION' ||
                !/rename|ambiguous|symbol/i.test(error?.message ?? '')) throw error;
        }
    }

    await vscode.window.showTextDocument(header);
    await renameAndCheck(objectReplacement, [source, objectReplacement, functionReplacement], 'RENAMED_SOURCE', docs);
    assert.equal(await header.save(), true);
    assert.equal(readFileSync(header.uri.fsPath, 'utf8'), header.getText());
    for (const doc of [shader, compute, ambiguous]) assert.equal(doc.isDirty, false);
    console.log('ADA_CHECK HLSL replacement-list binding at invocation, nested forwarding, and ambiguous rename guard');
};
