const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const command = (name, options) => vscode.commands.executeCommand('unityShaderAda.' + name, options);
const rangeKey = range => [range.start.line, range.start.character, range.end.line, range.end.character].join(':');

function span(doc, anchor, name) {
    const index = doc.getText().indexOf(anchor);
    const relative = anchor.lastIndexOf(name);
    assert.ok(index >= 0 && relative >= 0, anchor);
    return new vscode.Range(doc.positionAt(index + relative), doc.positionAt(index + relative + name.length));
}

async function focus(doc, marker) {
    const editor = await vscode.window.showTextDocument(doc);
    if (marker) {
        const offset = doc.getText().indexOf('// ' + marker);
        assert.ok(offset >= 0, marker);
        const line = doc.lineAt(doc.positionAt(offset).line);
        const caret = new vscode.Position(line.lineNumber, line.firstNonWhitespaceCharacterIndex + 1);
        editor.selection = new vscode.Selection(caret, caret);
    }
}

async function platform(platformClass) {
    assert.equal(await command('selectVariantTarget', {platformClass}), true);
}

async function expectMissing(doc, expected, description) {
    const wanted = expected.map(rangeKey).sort();
    const deadline = Date.now() + 10000;
    let diagnostics;
    let observed;
    do {
        diagnostics = vscode.languages.getDiagnostics(doc.uri).filter(issue =>
            issue.source === 'UnityShaderAda' && /^(?:Entry|Compute kernel) function not found\b/i.test(issue.message));
        observed = diagnostics.map(issue => rangeKey(issue.range)).sort();
        if (JSON.stringify(observed) === JSON.stringify(wanted)) break;
        await delay(75);
    } while (Date.now() < deadline);
    assert.deepEqual(observed, wanted, description + ' [' + doc.fileName + '] ' +
        diagnostics.map(issue => doc.getText(issue.range) + ' → ' + issue.message).join(', '));
    for (const issue of diagnostics) {
        assert.equal(issue.severity, vscode.DiagnosticSeverity.Warning);
        assert.ok(issue.message.includes(doc.getText(issue.range)), issue.message);
    }
}

async function expectDefinition(doc, range, expected, name) {
    const deadline = Date.now() + 8000;
    let locations;
    do {
        try {
            locations = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider', doc.uri, range.start.translate(0, 1)) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            locations = [];
        }
        if (locations.length === 1 && realpathSync(locations[0].uri.fsPath) === realpathSync(expected.uri.fsPath)) {
            assert.equal(expected.getText(locations[0].range), name);
            return;
        }
        await delay(80);
    } while (Date.now() < deadline);
    assert.fail('Expected definition for ' + name + ' in ' + expected.fileName);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = file => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', file));
    const [embedded, shared, external, header, regular, compute] = await Promise.all([
        'EmbeddedEntries.shader', 'SharedEntries.shader', 'ExternalEntries.shader', 'HeaderEntries.hlsl',
        'RegularDeclarations.hlsl', 'KernelEntries.compute',
    ].map(open));
    const originals = [embedded, shared, external, header, regular, compute]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));

    const mobile = [
        span(embedded, '#pragma vertex MissingMobileVertex', 'MissingMobileVertex'),
        span(embedded, '#pragma fragment MissingMobileFragment', 'MissingMobileFragment'),
    ];
    await focus(embedded, 'EMBEDDED_CURSOR');
    await platform('mobile');
    await expectMissing(embedded, mobile, 'Only selected mobile entries are missing');
    await platform('desktop');
    await expectMissing(embedded, [], 'Desktop entries are declared');
    await platform('mobile');
    await expectMissing(embedded, mobile, 'Return to mobile');
    await platform(null);
    await expectMissing(embedded, [], 'Automatic platform leaves both possible entry branches conservative');
    await platform('mobile');
    await expectMissing(embedded, mobile, 'Mobile reactivates the missing entries');
    assert.equal(await command('selectVariant', {mode: 'static'}), true);
    await expectMissing(embedded, [], 'Static mode does not claim a conditional entry is definitely missing');

    const sharedEntry = span(shared, '#pragma vertex SharedVert', 'SharedVert');
    await focus(shared, 'SHARED_A');
    await platform('mobile');
    await focus(shared, 'SHARED_B');
    await platform('desktop');
    await expectMissing(shared, [], 'A desktop Pass still defines the shared entry');
    await platform('mobile');
    await expectMissing(shared, [sharedEntry], 'Both applicable Passes miss the same shared pragma');
    await focus(shared, 'SHARED_A');
    await platform('desktop');
    await expectMissing(shared, [], 'Restoring one applicable definition clears the shared warning');

    const passes = new Map(shaderPasses(external.uri.fsPath, external.getText()).map(pass => [pass.passName, pass.id]));
    const special = passes.get('PragmaInclude');
    const ordinary = passes.get('OrdinaryInclude');
    assert.ok(special && ordinary);
    await focus(external, 'SPECIAL_CURSOR');
    await platform('mobile');
    await focus(external, 'ORDINARY_CURSOR');
    await platform('mobile');
    await expectMissing(external, [], 'Header warnings belong to the header, not either parent program');
    await expectDefinition(external, span(external, 'Shade(ordinary.payload)', 'Shade'), regular, 'Shade');
    await expectDefinition(external, span(external, 'Shade(ordinary.payload)', 'payload'), regular, 'payload');

    await focus(header);
    const missingHeader = span(header, '#pragma vertex MissingHeaderVertex', 'MissingHeaderVertex');
    assert.equal(await command('selectPassContext', {id: special}), true);
    await expectMissing(header, [missingHeader], 'Special include enables the active pragma entry');
    const unityVersion = process.env.ADA_PRAGMA_ENTRY_UNITY_VERSION || '6000.7.1f1';
    const ordinaryCarriesPragmas = unityVersion.startsWith('2022.3.');
    if (ordinaryCarriesPragmas) {
        await platform('desktop');
        await expectMissing(header, [], 'Clear the previous warning before testing the Unity 2022.3 ordinary route');
    }
    assert.equal(await command('selectPassContext', {id: ordinary}), true);
    await expectMissing(header, ordinaryCarriesPragmas ? [missingHeader] : [],
        ordinaryCarriesPragmas
            ? 'Unity 2022.3 project-owned ordinary include carries pragma entries'
            : 'Ordinary include does not contribute pragma entries');
    assert.equal(await command('selectPassContext', {id: special}), true);
    if (ordinaryCarriesPragmas) {
        await expectMissing(header, [], 'The special route still remembers desktop');
        await platform('mobile');
    }
    await expectMissing(header, [missingHeader], 'Restoring the mobile pragma include restores the exact warning');
    await platform('desktop');
    await expectMissing(header, [], 'Special include resolves the entry declared through a regular header');

    await focus(compute);
    const fragile = span(compute, '#pragma kernel FragileKernel', 'FragileKernel');
    assert.equal(await command('selectComputeKernel', {name: 'FragileKernel'}), true);
    await expectMissing(compute, [fragile], 'Selected kernel macro removes its entry definition');
    assert.equal(await command('selectComputeKernel', {name: 'GoodKernel'}), true);
    await expectMissing(compute, [], 'Other selected kernel keeps its entry definition');
    assert.equal(await command('selectComputeKernel', {name: 'FragileKernel'}), true);
    await expectMissing(compute, [fragile], 'Returning to the fragile kernel');
    assert.equal(await command('selectComputeKernel', {}), true);
    await expectMissing(compute, [], 'All kernels mode avoids an uncertain conditional diagnostic');

    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK variant pragma entry warnings across embedded programs, shared blocks, include modes and Compute kernels');
};
