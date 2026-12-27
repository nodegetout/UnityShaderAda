const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const {join} = require('node:path');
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

function lineOf(doc, anchor) {
    return on(doc, anchor, anchor, 0).line;
}

async function inactive(doc, inspect, expected) {
    const lines = inspect.map(anchor => lineOf(doc, anchor));
    const selection = expected.map(anchor => lineOf(doc, anchor)).sort((a, b) => a - b);
    const collect = result => result?.filter(lens =>
        lens.command?.command === 'unityShaderAda.configureInactiveBranch' &&
        lines.includes(lens.range.start.line)).map(lens => lens.range.start.line).sort((a, b) => a - b);
    const result = await request('vscode.executeCodeLensProvider', doc, 100,
        lenses => JSON.stringify(collect(lenses)) === JSON.stringify(selection));
    assert.deepEqual(collect(result), selection, expected.join(', '));
}

async function expectCompletion(doc, position, wanted, excluded) {
    const names = completion => new Set(completion?.items.map(item =>
        typeof item.label === 'string' ? item.label : item.label.label));
    const result = await request('vscode.executeCompletionItemProvider', doc, position,
        completion => names(completion).has(wanted) && !names(completion).has(excluded));
    assert.ok(names(result).has(wanted), 'Expected completion for ' + wanted);
    assert.ok(!names(result).has(excluded), 'Inactive completion must exclude ' + excluded);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const docs = await Promise.all([
        'LiveCommentMacros.shader', 'LiveCommentMacros.compute', 'LiveCommentMacros.hlsl', 'LiveCommentControls.hlsl'
    ].map(open));
    const [shader, compute, shared, controls] = docs;
    const originals = new Map(docs.map(doc => [doc, readFileSync(doc.uri.fsPath)]));
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();

    const site = (doc, anchor, token) => ({doc, range: tokenRange(doc, anchor, token)});
    const branches = ['#if defined(ADA_LIVE) && ADA_LEVEL == 2', '#elif defined(ADA_LEVEL) && ADA_LEVEL == 1', '#else'];
    const high = site(shared, 'return ToneLevelTwo;', 'ReadLiveTone');
    const low = site(shared, 'return ToneLevelOne;', 'ReadLiveTone');
    const callA = site(shader, 'return float4(ReadLiveTone() /', 'ReadLiveTone');
    const callB = site(shader, 'return float4((ReadLiveTone() + 4)', 'ReadLiveTone');
    const expectShared = async wanted => {
        const levelTwo = wanted === high;
        const current = levelTwo ? 'ToneLevelTwo' : 'ToneLevelOne';
        const excluded = levelTwo ? 'ToneLevelOne' : 'ToneLevelTwo';
        await inactive(shared, branches, [branches[levelTwo ? 1 : 0], branches[2]]);
        const caret = on(shared, 'return ' + current + ';', current, 0);
        await expectCompletion(shared, caret, current, excluded);
    };

    await vscode.window.showTextDocument(shared);
    await expectShared(low); // The standalone header's own ADA_LEVEL:1.
    await vscode.window.showTextDocument(shader);
    await assertDefinition(callA, high);
    await assertDefinition(callB, low);

    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    await vscode.window.showTextDocument(shared);
    const select = async name => {
        assert.ok(passes.has(name));
        assert.equal(await command('selectPassContext', {id: passes.get(name)}), true);
    };
    await select('LiveA');
    await expectShared(high);
    await select('LiveB');
    await expectShared(low);
    await select('LiveA');

    const shaderEditor = await vscode.window.showTextDocument(shader);
    const marker = tokenRange(shader, '//! ADA_LIVE;ADA_LEVEL:2', 'ADA_LEVEL:2');
    try {
        assert.equal(await shaderEditor.edit(builder => builder.replace(marker, 'ADA_LEVEL:1')), true);
        assert.equal(shader.isDirty, true);
        assert.deepEqual(readFileSync(shader.uri.fsPath), originals.get(shader));
        await assertDefinition(callA, low);
        await assertDefinition(callB, low);
        await vscode.window.showTextDocument(shared);
        await expectShared(low);
    } finally {
        const restoredEditor = await vscode.window.showTextDocument(shader);
        if (shader.getText(marker) === 'ADA_LEVEL:1') {
            assert.equal(await restoredEditor.edit(builder => builder.replace(marker, 'ADA_LEVEL:2')), true);
            assert.equal(await shader.save(), true);
        }
    }
    await assertDefinition(callA, high);
    await vscode.window.showTextDocument(shared);
    await expectShared(high);

    await vscode.window.showTextDocument(compute);
    for (const [name, anchor, inactiveLine] of [
        ['LiveKernelA', 'return KernelATone;', '#elif defined(KERNEL_B)'],
        ['LiveKernelB', 'return KernelBTone;', '#if defined(KERNEL_A)']
    ]) {
        assert.equal(await command('selectComputeKernel', {name}), true);
        const output = compute.getText().indexOf('Output[id.x] = ReadKernelTone() + (uint)ReadLiveTone();');
        assert.ok(output >= 0);
        for (const [token, declaration] of [
            ['ReadKernelTone', site(compute, anchor, 'ReadKernelTone')], ['ReadLiveTone', high]
        ]) {
            const tokenOffset = compute.getText().indexOf(token, output);
            const range = new vscode.Range(compute.positionAt(tokenOffset), compute.positionAt(tokenOffset + token.length));
            await assertDefinition({doc: compute, range}, declaration);
        }
        await inactive(compute, ['#if defined(KERNEL_A)', '#elif defined(KERNEL_B)'], [inactiveLine]);
    }

    await vscode.window.showTextDocument(controls);
    await inactive(controls, [
        '#if defined(ADA_DOCUMENTATION_ONLY)', '#else // NOT_DOCUMENTATION_MACRO',
        '#if defined(SHADER_API_METAL)', '#else // UNKNOWN_TARGET_ELSE'
    ], ['#if defined(ADA_DOCUMENTATION_ONLY)']);

    for (const doc of docs) {
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), originals.get(doc));
    }
    console.log('ADA_CHECK live comment macros in Shader Passes, shared HLSL, Compute Kernels, and unsaved edits');
};
