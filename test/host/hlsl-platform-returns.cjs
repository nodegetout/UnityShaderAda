const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'PlatformReturns.' + name));
    const [shader, compute, header] = await Promise.all(['shader', 'compute', 'hlsl'].map(open));
    const original = readFileSync(header.uri.fsPath);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const editor = await vscode.window.showTextDocument(header);
    const command = (name, args) => vscode.commands.executeCommand('unityShaderAda.' + name, args);
    const invoke = (name, position) => vscode.commands.executeCommand(name, header.uri, position);

    function site(wide, needle) {
        const line = wide ? '.bands.y;' : '.weight;';
        const source = header.getText();
        const offset = source.lastIndexOf('return Platform::Pick(', source.indexOf(line));
        const start = source.indexOf(needle, offset);
        assert.ok(offset >= 0 && start >= offset, line);
        return header.positionAt(start);
    }

    async function verify(wide) {
        const type = wide ? 'float2 vectorValue' : 'float scalarValue';
        const field = wide ? 'bands' : 'weight';
        const call = site(wide, 'Pick');
        const param = site(wide, 'Platform::Make');
        const deadline = Date.now() + 9000;
        let definitions;
        do {
            try {
                definitions = await invoke('vscode.executeDefinitionProvider', call);
                if (definitions?.length === 1 && header.lineAt(definitions[0].range.start.line).text.includes(type)) break;
            } catch (error) {
                if (!(error instanceof vscode.CancellationError) && error?.name !== 'Canceled') throw error;
            }
            await delay(80);
        } while (Date.now() < deadline);
        assert.equal(definitions?.length, 1, type);
        assert.ok(header.lineAt(definitions[0].range.start.line).text.includes(type), type);
        const signature = await invoke('vscode.executeSignatureHelpProvider', param);
        assert.match(signature.signatures[signature.activeSignature].label, new RegExp(type));
        const hover = await invoke('vscode.executeHoverProvider', call);
        assert.ok(hover.some(item => item.contents.some(content => (content.value ?? content).includes(type))), type);
        const fieldDefinitions = await invoke('vscode.executeDefinitionProvider', site(wide, field));
        assert.equal(fieldDefinitions?.length, 1, field);
        assert.equal(header.getText(fieldDefinitions[0].range), field);
        const inactiveDefinitions = await invoke('vscode.executeDefinitionProvider', site(!wide, 'Pick'));
        assert.deepEqual(inactiveDefinitions ?? [], []);
    }

    editor.selection = new vscode.Selection(site(true, 'Pick'), site(true, 'Pick'));
    const [pass] = shaderPasses(shader.uri.fsPath, shader.getText());
    assert.equal(await command('selectPassContext', {id: pass.id}), true);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    await verify(true);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'd3d11'}), true);
    await verify(false);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    const groupId = JSON.stringify(['multi_compile', ['ADA_FORCE_PORTABLE'], true]);
    assert.equal(await command('selectVariant', {groupId, keyword: 'ADA_FORCE_PORTABLE'}), true);
    await verify(false);

    for (const [kernel, wide] of [['MetalProbe', true], ['PortableProbe', false]]) {
        assert.equal(await command('selectPassContext', {id: compute.uri.fsPath + '#compute:' + kernel}), true);
        assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
        await verify(wide);
    }
    assert.deepEqual(readFileSync(header.uri.fsPath), original);
    console.log('ADA_CHECK platform, shader keyword, and Kernel macro projected nested return type and hover');
};
