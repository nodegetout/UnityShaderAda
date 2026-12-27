const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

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
    const [compute, shared, fallback, shader] = await Promise.all(
        ['KernelOwners.compute', 'KernelShared.hlsl', 'KernelFallback.hlsl', 'GraphicsOwner.shader'].map(open));
    const originals = [compute, shared, fallback, shader].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const [graphics] = shaderPasses(shader.uri.fsPath, shader.getText());
    assert.equal(graphics.passName, 'GraphicsOwner');

    const kernelId = name => compute.uri.fsPath + '#compute:' + name;
    const selectOwner = id => command('selectPassContext', {id});
    const computeCall = at(compute, 'Output[tid.x] = KernelValue(); }', 'KernelValue');
    const directCompute = async (name, marker) => {
        await vscode.window.showTextDocument(compute);
        assert.equal(await command('selectComputeKernel', {name}), true);
        await jump(compute, computeCall, compute, 'KernelValue', marker);
    };
    await directCompute('FallbackKernel', 'DIRECT_FALLBACK');
    const fallbackCall = at(compute, 'return ReadOwner(); } // DIRECT_FALLBACK', 'ReadOwner');
    await jump(compute, fallbackCall, fallback, 'ReadOwner');

    const sharedEditor = await vscode.window.showTextDocument(shared);
    const sharedCall = at(shared, 'return OwnerValue();', 'OwnerValue');
    sharedEditor.selection = new vscode.Selection(sharedCall, sharedCall);
    assert.equal(await selectOwner(kernelId('LiteralOwner')), true);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'LITERAL_KERNEL');
    assert.equal(await selectOwner(kernelId('ComputedOwner')), true);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'COMPUTED_KERNEL');
    assert.equal(await selectOwner(kernelId('FallbackKernel')), false, 'A kernel routed to another header is unrelated');
    await jump(shared, sharedCall, shared, 'OwnerValue', 'COMPUTED_KERNEL');
    assert.equal(await selectOwner(graphics.id), true, 'Graphics Passes and Compute Kernels share the owner picker');
    await jump(shared, sharedCall, shared, 'OwnerValue', 'GRAPHICS_PASS');
    assert.equal(await selectOwner(kernelId('ComputedOwner')), true);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'COMPUTED_KERNEL');

    await vscode.window.showTextDocument(compute);
    await jump(compute, computeCall, compute, 'KernelValue', 'DIRECT_FALLBACK');
    await directCompute('LiteralOwner', 'DIRECT_LITERAL');
    await vscode.window.showTextDocument(shared);
    await jump(shared, sharedCall, shared, 'OwnerValue', 'COMPUTED_KERNEL');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK shared HLSL Compute Kernel ownership, mixed ShaderLab owner, and independent direct kernel selection');
};
