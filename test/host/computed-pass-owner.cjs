const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const groupId = JSON.stringify(['multi_compile_local', ['ROUTE_ON'], true]);
const command = (name, value) => vscode.commands.executeCommand('unityShaderAda.' + name, value);

function at(doc, anchor, token) {
    const offset = doc.getText().indexOf(anchor);
    const inside = anchor.indexOf(token);
    assert.ok(offset >= 0 && inside >= 0, anchor);
    return doc.positionAt(offset + inside + 1);
}

async function definitions(doc, position) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, position) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error('F12 canceled at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
            await delay(125 * attempt);
        }
    }
}
async function jump(doc, position, expected, name, marker) {
    const file = realpathSync(expected.uri.fsPath);
    const deadline = Date.now() + 10000;
    let locations;
    do {
        locations = await definitions(doc, position);
        if (locations.length === 1 && realpathSync(locations[0].uri.fsPath) === file &&
            (!marker || expected.lineAt(locations[0].range.start.line).text.endsWith('// ' + marker))) break;
        await delay(75);
    } while (Date.now() < deadline);
    assert.equal(locations.length, 1, marker ?? name);
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), file);
    assert.equal(expected.getText(location.range), name);
    if (marker) assert.ok(expected.lineAt(location.range.start.line).text.endsWith('// ' + marker), marker);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, shared, fallback] = await Promise.all(
        ['ComputedOwners.shader', 'OwnedShared.hlsl', 'OwnerFallback.hlsl'].map(open));
    const originals = [shader, shared, fallback].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    for (const name of ['ConditionalObject', 'Stringified', 'Literal', 'Unrelated'])
        assert.ok(passes.has(name), name);
    const select = name => command('selectPassContext', {id: passes.get(name)});

    const shaderEditor = await vscode.window.showTextDocument(shader);
    const shaderCall = at(shader, 'return float4(ReadOwner(), 0, 0, 1); } // CONDITIONAL_CALL', 'ReadOwner');
    shaderEditor.selection = new vscode.Selection(shaderCall, shaderCall);
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await jump(shader, shaderCall, fallback, 'ReadOwner');

    const sharedEditor = await vscode.window.showTextDocument(shared);
    const sharedCall = at(shared, 'return OwnerValue();', 'OwnerValue');
    sharedEditor.selection = new vscode.Selection(sharedCall, sharedCall);
    assert.equal(await select('ConditionalObject'), true, 'Find a computed owner reachable only in ROUTE_ON');
    assert.equal(await select('Stringified'), true, 'Find a stringified include owner without any keyword selection');
    await jump(shared, sharedCall, shared, 'OwnerValue', 'STRINGIFIED_OWNER');
    assert.equal(await select('Unrelated'), false, 'An existing but unrelated Pass is not an owner');
    await jump(shared, sharedCall, shared, 'OwnerValue', 'STRINGIFIED_OWNER');

    assert.equal(await select('ConditionalObject'), true);
    assert.equal(await command('selectVariant', {groupId, keyword: 'ROUTE_ON'}), true);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'CONDITIONAL_OWNER');
    assert.equal(await select('Literal'), true, 'Literal owner discovery should remain available');
    await jump(shared, sharedCall, shared, 'OwnerValue', 'LITERAL_OWNER');
    assert.equal(await select('Stringified'), true);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'STRINGIFIED_OWNER');
    assert.equal(await select('ConditionalObject'), true);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'CONDITIONAL_OWNER');

    await vscode.window.showTextDocument(shader);
    await jump(shader, shaderCall, shared, 'ReadOwner');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK bounded variant discovery for computed include Pass owners and preserved literal contexts');
};
