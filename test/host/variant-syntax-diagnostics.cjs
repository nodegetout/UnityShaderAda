const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const command = (name, value) => vscode.commands.executeCommand('unityShaderAda.' + name, value);
const groupId = JSON.stringify(['multi_compile_local', ['BAD_BRANCH'], true]);

function warnings(doc) {
    return vscode.languages.getDiagnostics(doc.uri).filter(issue =>
        issue.code === 'shader-delimiter' ||
        (issue.source === 'UnityShaderAda' && /^Include could not be resolved/.test(issue.message)));
}

function expectedRange(doc, value) {
    const marker = value === ']' ? '2.0]' : '#include "' + value + '"';
    const anchor = doc.getText().indexOf(marker);
    assert.ok(anchor >= 0, marker);
    const start = anchor + marker.indexOf(value);
    return new vscode.Range(doc.positionAt(start), doc.positionAt(start + value.length));
}

async function inspect(doc, expected, description) {
    const range = expected && expectedRange(doc, expected);
    const matches = items => range
        ? items.length === 1 && items[0].range.isEqual(range) && doc.getText(items[0].range) === expected
        : items.length === 0;
    const deadline = Date.now() + 10000;
    let actual = warnings(doc);
    while (!matches(actual) && Date.now() < deadline) {
        await delay(75);
        actual = warnings(doc);
    }
    assert.ok(matches(actual), description + ' [' + doc.fileName + ']: ' +
        actual.map(issue => doc.getText(issue.range) + ' ' + issue.message).join(', '));
    for (const issue of actual) {
        assert.equal(issue.severity, vscode.DiagnosticSeverity.Warning);
        assert.equal(issue.code === 'shader-delimiter', expected === ']');
    }
}

async function focus(doc, pass) {
    const editor = await vscode.window.showTextDocument(doc);
    if (pass) {
        const offset = doc.getText().indexOf('// ' + pass + '_CURSOR');
        assert.ok(offset >= 0, pass);
        const line = doc.lineAt(doc.positionAt(offset).line);
        const caret = new vscode.Position(line.lineNumber, line.firstNonWhitespaceCharacterIndex + 1);
        editor.selection = new vscode.Selection(caret, caret);
    }
}
async function keyword(enabled) {
    assert.equal(await command('selectVariant', {groupId, keyword: enabled ? 'BAD_BRANCH' : ''}), true);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [
        embedDelimiter, embedMissing, externalOwner, externalDelimiter, externalMissing,
        kernelDelimiter, kernelMissing, shared, unknown,
    ] = await Promise.all([
        'EmbeddedDelimiter.shader', 'EmbeddedMissing.shader', 'ExternalVariants.shader', 'ExternalDelimiter.hlsl',
        'ExternalMissing.hlsl', 'KernelDelimiter.compute', 'KernelMissing.compute', 'SharedDelimiter.shader',
        'UnknownDelimiter.shader',
    ].map(open));
    const originals = [embedDelimiter, embedMissing, externalOwner, externalDelimiter, externalMissing,
        kernelDelimiter, kernelMissing, shared, unknown].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));

    for (const [doc, expected] of [[embedDelimiter, ']'], [embedMissing, 'MissingEmbedded.hlsl']]) {
        await focus(doc, 'Probe');
        if (expected === ']') await inspect(doc, undefined, 'Static parser remains conservative');
        await keyword(true);
        await inspect(doc, expected, 'Embedded bad branch is active');
        await keyword(false);
        await inspect(doc, undefined, 'Embedded bad branch is inactive');
    }
    await focus(embedDelimiter, 'Probe');
    await keyword(true);
    await inspect(embedDelimiter, ']', 'Embedded branch becomes active again');
    assert.equal(await command('selectVariant', {mode: 'static'}), true);
    await inspect(embedDelimiter, undefined, 'Static mode suppresses a conditional delimiter heuristic');

    const externalPasses = new Map(shaderPasses(externalOwner.uri.fsPath, externalOwner.getText())
        .map(pass => [pass.passName, pass.id]));
    for (const [doc, prefix, expected] of [
        [externalDelimiter, 'Delimiter', ']'],
        [externalMissing, 'Missing', 'MissingExternal.hlsl'],
    ]) {
        await focus(doc);
        assert.ok(externalPasses.has(prefix + 'Broken') && externalPasses.has(prefix + 'Clean'));
        assert.equal(await command('selectPassContext', {id: externalPasses.get(prefix + 'Broken')}), true);
        await inspect(doc, expected, 'Selected include Pass exposes the bad branch');
        assert.equal(await command('selectPassContext', {id: externalPasses.get(prefix + 'Clean')}), true);
        await inspect(doc, undefined, 'Selected include Pass hides the bad branch');
    }

    for (const [doc, expected] of [[kernelDelimiter, ']'], [kernelMissing, 'MissingKernel.hlsl']]) {
        await focus(doc);
        assert.equal(await command('selectComputeKernel', {name: 'BrokenKernel'}), true);
        await inspect(doc, expected, 'Selected Compute kernel exposes the bad branch');
        assert.equal(await command('selectComputeKernel', {name: 'CleanKernel'}), true);
        await inspect(doc, undefined, 'Selected Compute kernel hides the bad branch');
    }

    await focus(shared, 'SharedB');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await focus(shared, 'SharedA');
    await keyword(true);
    await inspect(shared, ']', 'Shared delimiter is active in A only');
    await focus(shared, 'SharedB');
    await keyword(true);
    await inspect(shared, ']', 'Shared delimiter appears once with both Passes active');
    await focus(shared, 'SharedA');
    await keyword(false);
    await inspect(shared, ']', 'Shared delimiter remains active in B');
    await focus(shared, 'SharedB');
    await keyword(false);
    await inspect(shared, undefined, 'Shared delimiter is now inactive in both Passes');

    await focus(unknown, 'Probe');
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    await inspect(unknown, ']', 'Known Metal branch is active');
    assert.equal(await command('selectVariantTarget', {graphicsApi: null}), true);
    await inspect(unknown, undefined, 'Unknown compiler branch remains conservative');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version, doc.fileName);
        assert.equal(doc.isDirty, false, doc.fileName);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original, doc.fileName);
    }
    console.log('ADA_CHECK exact variant syntax diagnostics across embedded ShaderLab, shared Passes, external includes and Compute kernels');
};
