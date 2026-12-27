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
        ['QualifiedOverloads.shader', 'QualifiedOverloads.compute', 'QualifiedOverloads.hlsl', 'OverloadAmbiguous.hlsl'].map(open));
    const docs = [shader, compute, header, ambiguous];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    function site(doc, anchor, token, occurrence = 0) {
        const source = doc.getText();
        let offset = -1;
        for (let step = 0; step <= occurrence; step++) {
            offset = source.indexOf(anchor, offset + 1);
            assert.ok(offset >= 0, anchor + ' #' + (occurrence + 1));
        }
        const relative = anchor.indexOf(token);
        assert.ok(relative >= 0, token);
        return {doc, range: new vscode.Range(doc.positionAt(offset + relative), doc.positionAt(offset + relative + token.length))};
    }

    async function expectSignature(doc, expression, parameter, count) {
        const position = site(doc, expression, expression).range.end.translate(0, -1);
        const hasExpected = result => result?.signatures[result.activeSignature]?.label.includes('(' + parameter);
        const result = await request('vscode.executeSignatureHelpProvider', doc, position, hasExpected);
        assert.ok(hasExpected(result), expression + ': ' + JSON.stringify(result));
        assert.equal(result.activeParameter, 0);
        if (count !== undefined) assert.equal(result.signatures.length, count, expression);
    }

    const scalar = site(header, 'float Shade(float scalarTone)', 'Shade');
    const nested = site(header, 'float Shade(float scalarTone)', 'Shade', 1);
    const second = site(header, 'float Shade(float scalarTone)', 'Shade', 2);
    const vector = site(header, 'float Shade(float2 vectorTone)', 'Shade');
    const lane = site(header, 'float Shade(uint laneTone)', 'Shade');
    const defaulted = site(header, 'float Default(float value, float bias', 'Default');
    const converted = site(header, 'float ConvertTone(float2 tone)', 'ConvertTone');
    const reopened = site(header, 'return Shade(value);', 'Shade');
    const scalarUses = [reopened];
    const vectorUses = [];
    const laneUses = [];
    const secondUses = [];
    const nestedUses = [];
    const defaultUses = [];
    const convertedUses = [];
    await assertDefinition(reopened, scalar);
    for (const doc of [shader, compute]) {
        await vscode.window.showTextDocument(doc);
        if (doc === shader) {
            for (const anchor of ['First::Shade(1.0f)', 'First::Default(1.0f)']) {
                const target = site(doc, anchor, anchor);
                assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi: 'metal'}, {
                    uri: doc.uri.toString(), position: target.range.start, version: doc.version
                }), true);
            }
        }
        for (const [expression, token, declaration, parameter, count, uses] of [
            ['First::Shade(float2(1, 2))', 'Shade', vector, 'float2 vectorTone', 3, vectorUses],
            ['First::Shade(1.0f)', 'Shade', scalar, 'float scalarTone', 3, scalarUses],
            ['First::Shade(1u)', 'Shade', lane, 'uint laneTone', 3, laneUses],
            ['First::ConvertTone(int2(1, 2))', 'ConvertTone', converted, 'float2 tone', 2, convertedUses],
            ['Second::Shade(1.0f)', 'Shade', second, 'float scalarTone', 1, secondUses],
            ['First::Nested::Shade(1.0f)', 'Shade', nested, 'float scalarTone', 1, nestedUses],
            ['First::Default(1.0f)', 'Default', defaulted, 'float value', 1, defaultUses]
        ]) {
            const use = site(doc, expression, token);
            uses.push(use);
            await expectSignature(doc, expression, parameter, count);
            await assertDefinition(use, declaration);
        }
    }
    for (const [declaration, uses] of [
        [scalar, scalarUses], [vector, vectorUses], [lane, laneUses], [second, secondUses],
        [nested, nestedUses], [defaulted, defaultUses], [converted, convertedUses]
    ]) await assertReferences(declaration, uses);

    await vscode.window.showTextDocument(ambiguous);
    const unclear = site(ambiguous, 'Ambiguous::Probe(supplied)', 'Probe');
    const exact = site(ambiguous, 'Ambiguous::Probe(float2(0, 1))', 'Probe');
    await assertDefinition(exact, site(ambiguous, 'float Probe(float2 value)', 'Probe'));
    const unclearArgument = site(ambiguous, 'Ambiguous::Probe(supplied)', 'Ambiguous::Probe(supplied)').range.end.translate(0, -1);
    const candidates = await request('vscode.executeSignatureHelpProvider', ambiguous, unclearArgument,
        result => result?.signatures.length === 2);
    assert.equal(candidates?.signatures.length, 2, 'Scalar conversion to two vector sizes remains ambiguous');
    try {
        const edit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
            ambiguous.uri, unclear.range.start.translate(0, 1), 'UnsafeProbe');
        assert.ok(!edit || edit.size === 0, 'Ambiguous calls must not rename a guessed overload');
    } catch (error) {
        if (error?.code === 'ERR_ASSERTION' || !/rename|ambiguous|symbol/i.test(error?.message ?? '')) throw error;
    }

    const from = scalarUses.find(use => use.doc === shader);
    await renameAndCheck(from, [scalar, ...scalarUses], 'RenamedShade', docs);
    for (const doc of [shader, compute, header]) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    assert.equal(ambiguous.isDirty, false);
    console.log('ADA_CHECK qualified HLSL overload signatures, precise references and rename, and ambiguity guard');
};
