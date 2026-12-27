const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const groupId = JSON.stringify(['multi_compile_local', ['ROUTE_ON'], true]);
const command = (name, args) => vscode.commands.executeCommand('unityShaderAda.' + name, args);

function position(doc, anchor, token) {
    const start = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(token);
    assert.ok(start >= 0 && inner >= 0, anchor);
    return doc.positionAt(start + inner + 1);
}

async function provider(name, doc, where) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, doc.uri, where);
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(name + ' canceled in ' + doc.fileName + ':' + (where.line + 1), {cause: error});
            await delay(125 * attempt);
        }
    }
}

async function expectDefinition(doc, anchor, token, expected, declaration) {
    const canonical = realpathSync(expected.uri.fsPath);
    const deadline = Date.now() + 10000;
    let locations;
    do {
        locations = await provider('vscode.executeDefinitionProvider', doc, position(doc, anchor, token)) ?? [];
        if (locations.length === 1 && realpathSync(locations[0].uri.fsPath) === canonical) break;
        await delay(75);
    } while (Date.now() < deadline);
    assert.equal(locations.length, 1, anchor);
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), canonical, anchor);
    if (declaration) {
        assert.equal(expected.getText(location.range), declaration);
        assert.match(expected.lineAt(location.range.start.line).text, new RegExp('\\b' + declaration + '\\('));
    } else {
        assert.ok(location.range.start.isEqual(new vscode.Position(0, 0)), anchor);
    }
}

async function expectSymbols(doc, anchor, token, present, absent) {
    const completion = await provider('vscode.executeCompletionItemProvider', doc, position(doc, anchor, token).translate(0, -1));
    const names = (completion?.items ?? []).filter(item => item.kind === vscode.CompletionItemKind.Function)
        .map(item => typeof item.label === 'string' ? item.label : item.label.label);
    for (const name of present) assert.ok(names.includes(name), 'Missing active symbol ' + name);
    for (const name of absent) assert.ok(!names.includes(name), 'Unexpected inactive symbol ' + name);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, compute, unknown, off, on, raw, expanded, literal] = await Promise.all([
        'ComputedIncludes.shader', 'ComputedIncludes.compute', 'UnknownInclude.shader',
        'ObjectOff.hlsl', 'ObjectOn.hlsl', 'Alias.hlsl', 'Alternative.hlsl', 'Literal.hlsl'
    ].map(open));
    const originals = [shader, compute, unknown, off, on, raw, expanded, literal]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const editor = await vscode.window.showTextDocument(shader);
    const call = 'return float4(ObjectValue()';
    const caret = position(shader, call, 'ObjectValue');
    editor.selection = new vscode.Selection(caret, caret);
    assert.equal(await command('selectVariant', {mode: 'default'}), true);

    await expectDefinition(shader, '#include OBJECT_HEADER', 'OBJECT_HEADER', off);
    await expectDefinition(shader, call, 'ObjectValue', off, 'ObjectValue');
    await expectDefinition(shader, '#include STRINGIFY(Alias.hlsl)', 'Alias', raw);
    await expectDefinition(shader, '#include STRINGIFY_EXPAND(Alias.hlsl)', 'Alias', expanded);
    await expectDefinition(shader, 'RawArgument()', 'RawArgument', raw, 'RawArgument');
    await expectDefinition(shader, 'ExpandedArgument()', 'ExpandedArgument', expanded, 'ExpandedArgument');
    await expectDefinition(shader, '#include "Literal.hlsl"', 'Literal.hlsl', literal);
    await expectDefinition(shader, 'LiteralValue()', 'LiteralValue', literal, 'LiteralValue');
    await expectSymbols(shader, call, 'ObjectValue', ['OnlyOff', 'RawArgument', 'ExpandedArgument', 'LiteralValue'], ['OnlyOn']);

    assert.equal(await command('selectVariant', {groupId, keyword: 'ROUTE_ON'}), true);
    await expectDefinition(shader, '#include OBJECT_HEADER', 'OBJECT_HEADER', on);
    await expectDefinition(shader, call, 'ObjectValue', on, 'ObjectValue');
    await expectSymbols(shader, call, 'ObjectValue', ['OnlyOn', 'RawArgument', 'ExpandedArgument', 'LiteralValue'], ['OnlyOff']);
    assert.equal(await command('selectVariant', {groupId, keyword: ''}), true);
    await expectDefinition(shader, '#include OBJECT_HEADER', 'OBJECT_HEADER', off);

    await vscode.window.showTextDocument(compute);
    for (const [name, header] of [['ComputeOn', on], ['ComputeOff', off]]) {
        assert.equal(await command('selectComputeKernel', {name}), true);
        await expectDefinition(compute, '#include OBJECT_HEADER', 'OBJECT_HEADER', header);
        await expectDefinition(compute, 'Output[id.x] = ObjectValue()', 'ObjectValue', header, 'ObjectValue');
    }

    const unknownEditor = await vscode.window.showTextDocument(unknown);
    const unknownCaret = position(unknown, call, 'ObjectValue');
    unknownEditor.selection = new vscode.Selection(unknownCaret, unknownCaret);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    await expectDefinition(unknown, '#include UNCERTAIN_HEADER', 'UNCERTAIN_HEADER', on);
    assert.equal(await command('selectVariantTarget', {graphicsApi: null}), true);
    const unresolved = await provider('vscode.executeDefinitionProvider', unknown,
        position(unknown, '#include UNCERTAIN_HEADER', 'UNCERTAIN_HEADER')) ?? [];
    assert.ok(!unresolved.some(location => location.uri.scheme === 'file' &&
        [off, on].some(header => realpathSync(header.uri.fsPath) === realpathSync(location.uri.fsPath))),
    'Automatic API must not navigate to an uncertain computed include');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK computed include F12 and active symbols across shader keywords, stringification, Compute kernels and an unknown path');
};
