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
    const [shader, compute, include] = await Promise.all(
        ['SymbolBinding.shader', 'SymbolBinding.compute', 'SymbolBindings.hlsl'].map(open));
    const docs = [shader, compute, include];
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.window.showTextDocument(shader);

    function shaderUse(anchor) {
        return [shader, anchor, 'Name "IndependentBinding"'];
    }
    const fixtures = [
        ['BindingValue', 'static const float BindingValue', 'RenamedBindingValue', [
            [include, 'return BindingValue + BINDING_OFFSET'],
            shaderUse('float observed = ReadBinding(2) + payload.value + BindingValue'),
            [compute, 'payload.value + BindingValue']
        ]],
        ['BindingPayload', 'struct BindingPayload', 'RenamedBindingPayload', [
            [include, 'typedef BindingPayload BindingAlias'],
            shaderUse('BindingPayload payload;'),
            [compute, 'BindingPayload payload;']
        ]],
        ['BindingAlias', 'typedef ', undefined, [[include, 'BindingAlias payload;']]],
        ['BINDING_OFFSET', '#define BINDING_OFFSET', undefined, [[include, 'return BindingValue + BINDING_OFFSET']]],
        ['BINDING_SCALE', '#define BINDING_SCALE', 'RENAMED_BINDING_SCALE', [
            [include, 'payload.value = BINDING_SCALE(inputValue);'],
            shaderUse('payload.value = BINDING_SCALE(1);'),
            [compute, 'payload.value = BINDING_SCALE(1);']
        ]]
    ];
    function symbol([name, anchor, , locations]) {
        const declaration = {doc: include, range: tokenRange(include, anchor, name)};
        const uses = locations.map(([doc, expression, limit]) => {
            if (!limit) return {doc, range: tokenRange(doc, expression, name)};
            const source = doc.getText();
            const start = source.indexOf(expression);
            const end = source.indexOf(limit);
            assert.ok(start >= 0 && end > start, expression);
            const offset = start + expression.indexOf(name);
            return {doc, range: new vscode.Range(doc.positionAt(offset), doc.positionAt(offset + name.length))};
        });
        return {declaration, uses};
    }

    for (const fixture of fixtures) {
        const {declaration, uses} = symbol(fixture);
        for (const use of uses) await assertDefinition(use, declaration);
        await assertReferences(declaration, uses);
    }

    const local = {doc: include, range: tokenRange(include, 'float BindingValue = 1', 'BindingValue')};
    const localUse = {doc: include, range: tokenRange(include, 'return BindingValue;', 'BindingValue')};
    await assertDefinition(localUse, local);
    const independentName = on(shader, 'Name "IndependentBinding"', 'IndependentBinding').line;
    const independentSites = [];
    for (let line = independentName + 1; line < shader.lineCount; line++) {
        const text = shader.lineAt(line).text;
        const index = text.indexOf('BindingValue');
        if (index >= 0 && !text.trimStart().startsWith('//'))
            independentSites.push({doc: shader, range: new vscode.Range(line, index, line, index + 'BindingValue'.length)});
    }
    assert.ok(independentSites.length >= 2, 'Independent Pass declares and uses a same-named global');
    await assertDefinition(independentSites[1], independentSites[0]);

    const global = symbol(fixtures[0]).uses.find(site => site.doc === shader);
    assert.ok(global);
    const findGlobal = result => result?.items.find(item =>
        (typeof item.label === 'string' ? item.label : item.label.label) === 'BindingValue');
    const completions = await request('vscode.executeCompletionItemProvider', shader,
        global.range.start.translate(0, 5), findGlobal);
    assert.ok(findGlobal(completions), 'Completion offers an included global in its Pass');

    for (const fixture of fixtures.filter(([, , replacement]) => replacement)) {
        const {declaration, uses} = symbol(fixture);
        assert.ok(uses.some(site => site.doc === shader), 'Rename must update a Shader consumer');
        assert.ok(uses.some(site => site.doc === compute), 'Rename must update a Compute consumer');
        await renameAndCheck(fixture[0] === 'BindingValue' ? uses.find(site => site.doc === shader) : declaration,
            [declaration, ...uses], fixture[2], docs);
    }
    for (const doc of docs) {
        assert.equal(await doc.save(), true);
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), doc.getText());
    }
    const unresolved = await open('UnresolvedBinding.compute');
    await vscode.window.showTextDocument(unresolved);
    const unknownRange = tokenRange(unresolved, 'KnownBinding + MissingBinding', 'MissingBinding');
    const diagnostics = () => vscode.languages.getDiagnostics(unresolved.uri)
        .filter(diagnostic => diagnostic.code === 'hlsl-unresolved-symbol');
    const deadline = Date.now() + 8000;
    while (!diagnostics().length && Date.now() < deadline) await delay(100);
    const issues = diagnostics();
    assert.deepEqual(issues.map(issue => locationKey(unresolved.uri, issue.range)),
        [locationKey(unresolved.uri, unknownRange)], 'Only the unknown operand should be marked');
    assert.equal(issues[0].severity, vscode.DiagnosticSeverity.Warning);
    assert.equal(unresolved.isDirty, false);
    console.log('ADA_CHECK HLSL global/type/macro definitions and references, exact cross-file rename, and scoped shadows');
};
