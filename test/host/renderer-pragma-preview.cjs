const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

async function provider(name, doc, ...args) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, doc.uri, ...args) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(name + ' canceled in ' + doc.fileName, {cause: error});
            await delay(125 * attempt);
        }
    }
}

function at(doc, anchor, name) {
    const start = doc.getText().indexOf(anchor);
    const offset = anchor.indexOf(name);
    assert.ok(start >= 0 && offset >= 0, anchor);
    return doc.positionAt(start + offset + 1);
}

async function select(doc, anchor, name, graphicsApi) {
    const editor = await vscode.window.showTextDocument(doc);
    const position = at(doc, anchor, name);
    editor.selection = new vscode.Selection(position, position);
    assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi}), true);
}

const locationKey = position => position.line + ':' + position.character;

async function expectLenses(doc, expected, context) {
    const wanted = expected.map(([pass, renderer]) =>
        locationKey(doc.positionAt(pass.segments[0].offset)) + ':' + renderer.toLowerCase()).sort();
    const labels = ['Metal', 'Vulkan'];
    const deadline = Date.now() + 10000;
    let matches;
    let actual;
    do {
        matches = (await provider('vscode.executeCodeLensProvider', doc, 100))
            .filter(item => /\bexcluded\b/i.test(item.command?.title ?? ''));
        actual = matches.map(item => {
            const title = item.command.title.toLowerCase();
            const renderer = labels.find(name => title.includes(name.toLowerCase()));
            return locationKey(item.range.start) + ':' + (renderer?.toLowerCase() ?? title);
        }).sort();
        if (JSON.stringify(wanted) === JSON.stringify(actual)) return;
        await delay(75);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, wanted, context + ': ' + matches.map(item => item.command.title).join(', '));
}

async function expectMacro(doc, anchor, value) {
    const hovers = await provider('vscode.executeHoverProvider', doc, at(doc, anchor, 'SHADER_TARGET'));
    const text = hovers.flatMap(item => item.contents.map(content =>
        typeof content === 'string' ? content : content.value)).join('\n');
    if (value === undefined) {
        assert.doesNotMatch(text, /#define SHADER_TARGET \d+/, 'An excluded Pass must not expose a variant target macro');
    } else {
        assert.match(text, new RegExp('^#define SHADER_TARGET ' + value + '$', 'm'));
    }
}

async function expectStaticDefinition(doc, name) {
    const locations = await provider('vscode.executeDefinitionProvider', doc, at(doc, 'return float4(' + name + '()', name));
    assert.equal(locations.length, 1, name);
    assert.equal(realpathSync(locations[0].uri.fsPath), realpathSync(doc.uri.fsPath));
    assert.equal(doc.getText(locations[0].range), name);
    assert.match(doc.lineAt(locations[0].range.start.line).text, new RegExp('float ' + name + '\\(\\)'));
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, included, header] = await Promise.all([
        'RendererPreview.shader', 'IncludedRenderer.shader', 'RendererPragmas.hlsl',
    ].map(open));
    const originals = [shader, included, header].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass]));
    const only = passes.get('MetalOnly');
    const excluded = passes.get('NoMetal');
    assert.ok(only && excluded);
    const macroA = 'float ModelA() { return float(SHADER_TARGET); }';
    const macroB = 'float ModelB() { return float(SHADER_TARGET); }';

    await select(shader, macroA, 'ModelA', 'metal');
    await select(shader, macroB, 'ModelB', 'vulkan');
    await expectLenses(shader, [], 'Both Passes support their selected API');
    await expectMacro(shader, macroA, 45);
    await expectMacro(shader, macroB, 35);

    await select(shader, macroA, 'ModelA', 'vulkan');
    await expectLenses(shader, [[only, 'Vulkan']], 'Only the Metal-only Pass is excluded');
    await expectMacro(shader, macroA, undefined);
    await expectStaticDefinition(shader, 'ModelA');
    await expectMacro(shader, macroB, 35);

    await select(shader, macroB, 'ModelB', 'metal');
    await expectLenses(shader, [[only, 'Vulkan'], [excluded, 'Metal']], 'Each Pass reports its own selected API');
    await expectMacro(shader, macroB, undefined);
    await expectStaticDefinition(shader, 'ModelB');

    await select(shader, macroA, 'ModelA', 'metal');
    await expectLenses(shader, [[excluded, 'Metal']], 'Restored Metal support leaves the other Pass excluded');
    await expectMacro(shader, macroA, 45);
    await select(shader, macroB, 'ModelB', null);
    await expectLenses(shader, [], 'Automatic API clears the exclusion lens');

    const [headerPass] = shaderPasses(included.uri.fsPath, included.getText());
    assert.ok(headerPass);
    await select(included, 'float4 Frag() : SV_Target', 'Frag', 'vulkan');
    await expectLenses(included, [[headerPass, 'Vulkan']], 'Pragma include excludes Vulkan in the owner program');
    await select(included, 'float4 Frag() : SV_Target', 'Frag', 'metal');
    await expectLenses(included, [], 'Include restriction allows Metal');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK renderer pragma exclusion lenses, independent Passes, static navigation and pragma include');
};
