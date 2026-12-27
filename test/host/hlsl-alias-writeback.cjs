const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');


function on(doc, lineAnchor, token, inside = 1) {
    const matches = doc.getText().split(/\r?\n/).map((text, line) => ({text, line}))
        .filter(({text}) => text.includes(lineAnchor));
    assert.equal(matches.length, 1, lineAnchor);
    const {text, line} = matches[0];
    const offset = /^[A-Za-z_]\w*$/.test(token)
        ? text.search(new RegExp('\\b' + token + '\\b'))
        : text.indexOf(token);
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

function site(doc, anchor, token) {
    return {doc, range: tokenRange(doc, anchor, token)};
}

async function assertSignature(use, expectedParameter) {
    const {doc, range} = use;
    const text = doc.lineAt(range.end.line).text;
    const end = text.lastIndexOf(');');
    assert.ok(end > range.end.character, text);
    const expected = (help) => help?.signatures[help.activeSignature]?.label.includes('(' + expectedParameter + ')');
    const result = await request('vscode.executeSignatureHelpProvider', doc,
        new vscode.Position(range.end.line, end), expected);
    assert.ok(expected(result), text + ': ' + JSON.stringify(result));
    assert.equal(result.activeParameter, 0);
}

async function assertNoBindingTo(use, declarations) {
    const {doc, range} = use;
    const caret = range.start.translate(0, 1);
    const keys = new Set(declarations.map(siteKey));
    const results = await request('vscode.executeDefinitionProvider', doc, caret, () => true);
    assert.ok(!results?.some(location => keys.has(locationKey(location.uri, location.range))),
        doc.lineAt(caret.line).text + ' must not navigate to a rejected declaration');
    let edit;
    try {
        edit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', doc.uri, caret, 'UnsafeWriteback');
    } catch (error) {
        if (!/rename|ambiguous|symbol/i.test(error?.message ?? '')) throw error;
    }
    assert.ok(!edit?.entries().some(([uri, changes]) =>
        changes.some(change => keys.has(locationKey(uri, change.range)))),
        doc.lineAt(caret.line).text + ' must not rename a rejected declaration');
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, include, guards] = await Promise.all(
        ['AliasWriteback.shader', 'AliasWriteback.compute', 'AliasWriteback.hlsl', 'WritebackGuards.hlsl'].map(open));
    const docs = [shader, compute, include];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const aliasShade = site(include, 'Shade(Links::CrossAlias vectorTone)', 'Shade');
    const scalarShade = site(include, 'Shade(float scalarTone)', 'Shade');
    const aliasUses = [];
    const scalarUses = [];
    const outWrite = site(include, 'Write(out uint value)', 'Write');
    const inoutUpdate = site(include, 'Update(inout uint value)', 'Update');
    const writes = [];
    const updates = [];
    for (const doc of [shader, compute]) {
        await vscode.window.showTextDocument(doc);
        const aliasCall = site(doc, 'Scope::Shade(localTone)', 'Shade');
        const scalarCall = site(doc, 'Scope::Shade(1.0f)', 'Shade');
        aliasUses.push(aliasCall);
        scalarUses.push(scalarCall);
        await assertDefinition(aliasCall, aliasShade);
        await assertSignature(aliasCall, 'Links::CrossAlias vectorTone');
        await assertDefinition(scalarCall, scalarShade);
        await assertSignature(scalarCall, 'float scalarTone');
        const write = site(doc, 'Scope::Write(outputValue)', 'Write');
        const update = site(doc, 'Scope::Update(updateValue)', 'Update');
        writes.push(write);
        updates.push(update);
        await assertDefinition(write, outWrite);
        await assertSignature(write, 'out uint value');
        await assertDefinition(update, inoutUpdate);
        await assertSignature(update, 'inout uint value');
    }
    await assertReferences(aliasShade, aliasUses);
    await assertReferences(scalarShade, scalarUses);
    await assertReferences(outWrite, writes);
    await assertReferences(inoutUpdate, updates);

    await vscode.window.showTextDocument(guards);
    const soleWrite = site(guards, 'void Write(out float value)', 'Write');
    await assertDefinition(site(guards, 'Guard::Write(writable)', 'Write'), soleWrite);
    await assertNoBindingTo(site(guards, 'Guard::Write(fixedValue)', 'Write'), [soleWrite]);
    await assertNoBindingTo(site(guards, 'Guard::Write(1u)', 'Write'), [soleWrite]);
    await assertNoBindingTo(site(guards, 'Guard::Wide(wrongShape)', 'Wide'),
        [site(guards, 'void Wide(inout float2 value)', 'Wide')]);
    await assertNoBindingTo(site(guards, 'Guard::Crossed(a, b)', 'Crossed'), [
        site(guards, 'Crossed(in float a, out uint b)', 'Crossed'),
        site(guards, 'Crossed(out uint a, in float b)', 'Crossed')
    ]);
    await assertNoBindingTo(site(guards, 'Guard::Duplicate(float2(1, 2))', 'Duplicate'), [
        site(guards, 'Duplicate(ToneAlias tone)', 'Duplicate'),
        site(guards, 'Duplicate(float2 tone)', 'Duplicate')
    ]);

    await renameAndCheck(aliasUses[0], [aliasShade, ...aliasUses], 'RenamedShade', docs);
    for (const doc of docs) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    console.log('ADA_CHECK aliased numeric overloads, converted writeback ranking, ambiguous guards, and scope-safe rename');
};
