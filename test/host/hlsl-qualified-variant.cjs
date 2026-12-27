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
                throw new Error(provider + ' at ' + doc.fileName + ':' + (position.line === undefined ? ' document' : position.line + 1), {cause: error});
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

const command = (name, argument) => vscode.commands.executeCommand('unityShaderAda.' + name, argument);

async function assertSignature(use, scalarParameter, vectorParameter, vectorCall) {
    const {doc, range} = use;
    const line = doc.lineAt(range.end.line).text;
    const end = line.lastIndexOf(');');
    assert.ok(end > range.end.character, line);
    const active = help => help?.signatures[help.activeSignature]?.label;
    const scalar = 'float Shade(float ' + scalarParameter + ')';
    const vector = 'float Shade(float2 ' + vectorParameter + ')';
    const expected = vectorCall ? vector : scalar;
    const result = await request('vscode.executeSignatureHelpProvider', doc,
        new vscode.Position(range.end.line, end), help => active(help) === expected);
    assert.equal(active(result), expected, line + ': ' + JSON.stringify(result));
    assert.equal(result.activeParameter, 0);
    assert.deepEqual(result.signatures.map(item => item.label).sort(), [scalar, vector].sort());
}

async function rejectRename(use, description) {
    const {doc, range} = use;
    let result;
    try {
        result = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider',
            doc.uri, range.start.translate(0, 1), 'IncorrectPartialRename');
    } catch (error) {
        const rejected = /rename|ambiguous|symbol/i.test(error?.message ?? '');
        if (!rejected) throw error;
    }
    assert.ok(!result || result.size === 0, description);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, primary, secondary] = await Promise.all(
        ['QualifiedVariant.shader', 'QualifiedVariant.compute', 'VariantPrimary.hlsl', 'VariantSecondary.hlsl'].map(open));
    const originals = new Map([shader, compute, primary, secondary].map(doc => [doc, readFileSync(doc.uri.fsPath)]));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const site = (doc, anchor) => ({doc, range: tokenRange(doc, anchor, 'Shade')});
    const high = {
        scalarDeclaration: site(primary, 'PRIMARY_SCALAR'), vectorDeclaration: site(primary, 'PRIMARY_VECTOR'),
        scalar: 'primaryValue', vector: 'primaryVector'
    };
    const low = {
        scalarDeclaration: site(secondary, 'SECONDARY_SCALAR'), vectorDeclaration: site(secondary, 'SECONDARY_VECTOR'),
        scalar: 'secondaryValue', vector: 'secondaryVector'
    };
    const check = async ([scalarUse, vectorUse], target) => {
        await assertDefinition(scalarUse, target.scalarDeclaration);
        await assertSignature(scalarUse, target.scalar, target.vector, false);
        await assertDefinition(vectorUse, target.vectorDeclaration);
        await assertSignature(vectorUse, target.scalar, target.vector, true);
    };

    const shaderEditor = await vscode.window.showTextDocument(shader);
    const passA = [site(shader, 'A_SCALAR'), site(shader, 'A_VECTOR')];
    const passB = [site(shader, 'B_SCALAR'), site(shader, 'B_VECTOR')];
    await check(passA, high);
    await check(passB, low);

    const mode = tokenRange(shader, '//! MODE:1', 'MODE:1');
    try {
        assert.equal(await shaderEditor.edit(builder => builder.replace(mode, 'MODE:2')), true);
        assert.equal(shader.isDirty, true);
        assert.deepEqual(readFileSync(shader.uri.fsPath), originals.get(shader));
        await check(passA, low);
        await check(passB, low);
    } finally {
        if (shader.getText(mode) === 'MODE:2') {
            assert.equal(await shaderEditor.edit(builder => builder.replace(mode, 'MODE:1')), true);
            assert.equal(await shader.save(), true);
        }
    }
    await check(passA, high);
    await check(passB, low);

    const computeEditor = await vscode.window.showTextDocument(compute);
    const shared = [site(compute, 'KERNEL_SCALAR'), site(compute, 'KERNEL_VECTOR')];
    const [sharedUse] = shared;
    computeEditor.selection = new vscode.Selection(sharedUse.range.start, sharedUse.range.start);
    for (const [name, target] of [['KernelA', high], ['KernelB', low], ['KernelA', high]]) {
        assert.equal(await command('selectComputeKernel', {name}), true);
        await check(shared, target);
        await rejectRename(sharedUse, name + ' preview must not narrow the project-wide rename');
    }
    assert.equal(await command('selectComputeKernel', {}), true);
    assert.equal(await command('selectVariant', {mode: 'static'}), true);
    await rejectRename(sharedUse, 'The same call has two definitions across the unselected kernels');

    for (const [doc, bytes] of originals) {
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK qualified variants follow active computed includes while rename guards all kernels');
};
