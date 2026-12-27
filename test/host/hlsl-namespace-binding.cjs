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
    const [shader, compute, header] = await Promise.all(
        ['NamespaceBinding.shader', 'NamespaceBinding.compute', 'NamespaceBindings.hlsl'].map(open));
    const docs = [shader, compute, header];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.window.showTextDocument(shader);

    function declared(anchor, name) {
        return {doc: header, range: tokenRange(header, anchor, name)};
    }

    function qualified(scope, name) {
        return docs.flatMap(doc => {
            const matches = [];
            const pattern = new RegExp('(?<![\\w:])' + scope + '::' + name + '\\b', 'g');
            for (let line = 0; line < doc.lineCount; line++) {
                const text = doc.lineAt(line).text.split('//')[0];
                for (const match of text.matchAll(pattern)) {
                    const start = match.index + scope.length + 2;
                    matches.push({doc, range: new vscode.Range(line, start, line, start + name.length)});
                }
            }
            assert.ok(doc === header || matches.length, 'Missing ' + scope + '::' + name + ' in ' + doc.fileName);
            return matches;
        });
    }

    const firstShade = declared('static const float Shade = 7', 'Shade');
    const secondShade = declared('static const float Shade = 19', 'Shade');
    const firstPayload = declared('struct Payload { float firstValue;', 'Payload');
    const secondPayload = declared('struct Payload { float secondValue;', 'Payload');
    const localShade = declared('float Shade = 3', 'Shade');
    const localUse = declared('        return Shade;', 'Shade');
    const reopened = on(header, 'float NamespaceShade()', 'Shade;', 0);
    const firstShadeUses = [...qualified('First', 'Shade'),
        {doc: header, range: new vscode.Range(reopened, reopened.translate(0, 'Shade'.length))}];
    const secondShadeUses = qualified('Second', 'Shade');
    const nestedPayload = declared('struct Payload { float nestedValue;', 'Payload');
    const nestedPayloadUses = qualified('First::Nested', 'Payload');

    for (const [declaration, uses] of [
        [firstShade, firstShadeUses], [secondShade, secondShadeUses],
        [firstPayload, qualified('First', 'Payload')], [secondPayload, qualified('Second', 'Payload')],
        [nestedPayload, nestedPayloadUses], [localShade, [localUse]]
    ]) {
        for (const use of uses) await assertDefinition(use, declaration);
        await assertReferences(declaration, uses);
    }

    for (const [target, sites, replacement] of [
        [localUse, [localShade, localUse], 'LocalShadeOnly'],
        [secondShadeUses[0], [secondShade, ...secondShadeUses], 'SecondShadeOnly']
    ]) {
        const edit = await request('vscode.executeDocumentRenameProvider', target.doc,
            target.range.start.translate(0, 1), result => Boolean(result?.size), replacement);
        assert.ok(edit);
        assert.deepEqual(edit.entries().flatMap(([uri, edits]) =>
            edits.map(change => locationKey(uri, change.range))).sort(), sites.map(siteKey).sort());
    }

    const use = firstShadeUses.find(site => site.doc === shader);
    const completePosition = use.range.start.translate(0, 2);
    const label = item => typeof item.label === 'string' ? item.label : item.label.label;
    const completions = await request('vscode.executeCompletionItemProvider', shader, completePosition,
        result => result?.items.some(item => label(item) === 'Shade'));
    const shadeItems = completions.items.filter(item => label(item) === 'Shade');
    assert.equal(shadeItems.length, 1);
    const [shadeItem] = shadeItems;
    assert.ok(!completions.items.some(item => label(item) === 'ShadeOther'), 'A different scope must not supply options');
    assert.equal(shader.getText(shadeItem.range instanceof vscode.Range ? shadeItem.range : shadeItem.range.replacing), 'Shade');

    await renameAndCheck(use, [firstShade, ...firstShadeUses], 'RenamedShade', docs);
    await renameAndCheck(declared('struct Payload { float firstValue;', 'Payload'),
        [declared('struct Payload { float firstValue;', 'Payload'), ...qualified('First', 'Payload')], 'RenamedPayload', docs);
    for (const doc of docs) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    console.log('ADA_CHECK namespace-qualified HLSL definitions, references, scoped completion, and exact rename');
};
