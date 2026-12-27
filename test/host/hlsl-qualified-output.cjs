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
    const [shader, compute, header, guards] = await Promise.all(
        ['QualifiedOutput.shader', 'QualifiedOutput.compute', 'QualifiedOutput.hlsl', 'OutputOverloadGuards.hlsl'].map(open));
    const docs = [shader, compute, header, guards];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    function site(doc, anchor, token = 'Choose') {
        const source = doc.getText();
        const relative = anchor.indexOf(token);
        const offset = source.indexOf(anchor);
        assert.ok(offset >= 0 && relative >= 0, anchor + ' in ' + doc.fileName);
        assert.equal(source.indexOf(anchor, offset + anchor.length), -1, 'Ambiguous anchor ' + anchor);
        const start = offset + relative;
        return {doc, range: new vscode.Range(doc.positionAt(start), doc.positionAt(start + token.length))};
    }

    async function signatures(doc, expression, parameter) {
        const caret = site(doc, expression, expression).range.end.translate(0, -1);
        const pick = help => help?.signatures[help.activeSignature]?.label;
        const matches = result => pick(result)?.includes('(' + parameter + ')');
        const result = await request('vscode.executeSignatureHelpProvider', doc, caret, matches);
        assert.ok(matches(result), expression + ': ' + JSON.stringify(result));
        assert.equal(result.activeParameter, 0);
    }

    const scalar = site(header, 'float Choose(in float value)');
    const writable = site(header, 'float Choose(out float2 outputValue)');
    const lane = site(header, 'float Choose(inout uint lane)');
    const scalarUses = [];
    const outputUses = [];
    const laneUses = [];
    for (const doc of [shader, compute]) {
        await vscode.window.showTextDocument(doc);
        if (doc === shader) {
            assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi: 'metal'}, {
                uri: doc.uri.toString(), position: site(doc, 'First::Choose(outputValue)').range.start, version: doc.version
            }), true);
        }
        for (const [expression, declaration, parameter, uses] of [
            ['First::Choose(inputValue)', scalar, 'in float value', scalarUses],
            ['First::Choose(outputValue)', writable, 'out float2 outputValue', outputUses],
            ['First::Choose(lane)', lane, 'inout uint lane', laneUses],
            ['First::Choose(swizzleValue.yz)', writable, 'out float2 outputValue', outputUses]
        ]) {
            const use = site(doc, expression);
            uses.push(use);
            await signatures(doc, expression, parameter);
            await assertDefinition(use, declaration);
        }
    }
    for (const [declaration, uses] of [[scalar, scalarUses], [writable, outputUses], [lane, laneUses]])
        await assertReferences(declaration, uses);

    const guardOutput = site(guards, 'float Choose(out float2 destination)');
    const guardLane = site(guards, 'float Choose(inout uint lane)');
    const outputDeclarations = new Set([siteKey(guardOutput), siteKey(guardLane)]);
    await vscode.window.showTextDocument(guards);
    await assertDefinition(site(guards, 'Guard::Choose(writable)'), guardOutput);
    for (const expression of [
        'Guard::Choose(float2(1, 2))', 'Guard::Choose(fixedValue)', 'Guard::Choose(lanes.xx)',
        'Guard::Choose(wider)', 'Guard::Choose(1u)', 'Guard::Choose(fixedLane)'
    ]) {
        const use = site(guards, expression);
        const caret = use.range.start.translate(0, 1);
        const definitions = await request('vscode.executeDefinitionProvider', guards, caret, () => true);
        assert.ok(!definitions?.some(location => outputDeclarations.has(locationKey(location.uri, location.range))),
            expression + ' must not resolve to an output declaration');
        let edit;
        try {
            edit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
                guards.uri, caret, 'GuardedRename');
        } catch (error) {
            const rejected = /rename|ambiguous|symbol/i.test(error?.message ?? '');
            if (!rejected) throw error;
        }
        const keys = edit?.entries().flatMap(([uri, changes]) =>
            changes.map(change => locationKey(uri, change.range))) ?? [];
        assert.ok(!keys.some(key => outputDeclarations.has(key)), expression + ' cannot rename an output declaration');
    }

    const laneEdit = await request('vscode.executeDocumentRenameProvider', shader, laneUses[0].range.start.translate(0, 1),
        result => Boolean(result?.size), 'RenamedLane');
    const laneKeys = laneEdit?.entries().flatMap(([uri, changes]) =>
        changes.map(change => locationKey(uri, change.range))) ?? [];
    assert.deepEqual(laneKeys.sort(), [lane, ...laneUses].map(siteKey).sort(), 'The inout overload has its own exact rename plan');

    await renameAndCheck(outputUses[0], [writable, ...outputUses], 'RenamedChoose', docs);
    for (const doc of [shader, compute, header]) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    assert.equal(guards.isDirty, false);
    console.log('ADA_CHECK exact writable HLSL out/inout calls, isolated references and rename, and unsafe output guards');
};
