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

    async function verifyCompilerMacros() {
        const prefix = '#if defined(SHADER_API_';
        const offset = header.getText().indexOf(prefix);
        assert.ok(offset >= 0, prefix);
        const completion = await invoke('vscode.executeCompletionItemProvider', header.positionAt(offset + prefix.length));
        const items = new Map(completion.items.map(item => [item.label, item]));
        assert.equal(items.get('SHADER_API_METAL')?.kind, vscode.CompletionItemKind.Constant);
        assert.equal(items.get('SHADER_API_D3D11')?.kind, vscode.CompletionItemKind.Constant);
        assert.equal(items.get('SHADER_API_VULKAN')?.detail, 'Unity compiler macro');
        assert.equal(items.get('SHADER_API_MOBILE')?.kind, vscode.CompletionItemKind.Constant);
        assert.ok(!items.has('SHADER_API_TYPO'));
    }

    async function quickDocumentation(position, name) {
        const hover = await invoke('vscode.executeHoverProvider', position);
        const match = hover.find(item => item.range && header.getText(item.range) === name);
        const text = items => items.flatMap(item => item.contents.map(content => content.value ?? content)).join('\n');
        assert.ok(match, `Missing quick documentation range for ${name} (returned: ${text(hover)})`);
        return text([match]);
    }

    async function verifyMacroExpansion(wide) {
        const macroReference = '#if ADA_USE_WIDE\n    typedef';
        const offset = header.getText().indexOf(macroReference);
        assert.ok(offset >= 0);
        const macroDoc = await quickDocumentation(header.positionAt(offset + '#if '.length + 1), 'ADA_USE_WIDE');
        assert.match(macroDoc, /#define ADA_USE_WIDE ADA_JOIN\(ADA_, WIDE\)/);
        assert.match(macroDoc, new RegExp(`Expansion Preview[\\s\\S]*?\\b${wide ? '1' : '0'}\\b`));
        assert.match(macroDoc, /PlatformReturns\.hlsl/);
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
        const pickDoc = await quickDocumentation(call.translate(0, 1), 'Pick');
        assert.ok(pickDoc.includes(`${wide ? 'VectorResult' : 'ScalarResult'} Pick(${type})`), pickDoc);
        assert.match(pickDoc, /Namespace Platform/);
        assert.match(pickDoc, /PlatformReturns\.hlsl/);
        const source = header.getText();
        const aliasUse = source.indexOf('Shape Make(float value) { return ' + (wide ? 'float2' : 'value'));
        assert.ok(aliasUse >= 0);
        const aliasDoc = await quickDocumentation(header.positionAt(aliasUse + 1), 'Shape');
        assert.ok(aliasDoc.includes(`typedef ${wide ? 'float2' : 'float'} Shape;`), aliasDoc);
        assert.match(aliasDoc, /Namespace Platform/);
        assert.ok(aliasDoc.includes(`Underlying type ${wide ? 'float2' : 'float'}\n`), aliasDoc);
        assert.match(aliasDoc, /PlatformReturns\.hlsl/);
        const makeDoc = await quickDocumentation(site(wide, 'Make').translate(0, 1), 'Make');
        assert.match(makeDoc, /Shape Make\(float value\)/);
        assert.doesNotMatch(makeDoc, /\{ return/);
        await verifyMacroExpansion(wide);
        const fieldDefinitions = await invoke('vscode.executeDefinitionProvider', site(wide, field));
        assert.equal(fieldDefinitions?.length, 1, field);
        assert.equal(header.getText(fieldDefinitions[0].range), field);
        const inactiveDefinitions = await invoke('vscode.executeDefinitionProvider', site(!wide, 'Pick'));
        assert.deepEqual(inactiveDefinitions ?? [], []);
    }

    editor.selection = new vscode.Selection(site(true, 'Pick'), site(true, 'Pick'));
    const [pass] = shaderPasses(shader.uri.fsPath, shader.getText());
    assert.equal(await command('selectPassContext', {id: pass.id}), true);
    await verifyCompilerMacros();
    const definition = header.getText().indexOf('#define ADA_USE_WIDE');
    assert.ok(definition >= 0);
    const declarationDoc = await quickDocumentation(header.positionAt(definition + '#define '.length + 1), 'ADA_USE_WIDE');
    assert.doesNotMatch(declarationDoc, /Expansion Preview/);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    await verifyCompilerMacros();
    await verify(true);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'd3d11'}), true);
    await verifyCompilerMacros();
    await verify(false);
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    const groupId = JSON.stringify(['multi_compile', ['ADA_FORCE_PORTABLE'], true]);
    assert.equal(await command('selectVariant', {groupId, keyword: 'ADA_FORCE_PORTABLE'}), true);
    await verify(false);

    for (const [kernel, wide] of [['MetalProbe', true], ['PortableProbe', false]]) {
        assert.equal(await command('selectPassContext', {id: compute.uri.fsPath + '#compute:' + kernel}), true);
        assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
        await verifyCompilerMacros();
        await verify(wide);
    }
    assert.deepEqual(readFileSync(header.uri.fsPath), original);
    console.log('ADA_CHECK macro expansion, typedef and function quick documentation, and platform macro completion across Pass and Kernel contexts');
};
