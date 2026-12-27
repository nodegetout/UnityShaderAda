const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const branchCommand = 'unityShaderAda.configureInactiveBranch';
const groupId = JSON.stringify(['multi_compile_local', ['OPTION'], true]);
const command = (name, args) => vscode.commands.executeCommand('unityShaderAda.' + name, args);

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
            if (attempt >= 4 || Date.now() >= deadline) {
                throw new Error(name + ' canceled in ' + doc.fileName, {cause: error});
            }
            await delay(125 * attempt);
        }
    }
}

function cursor(doc, anchor, name) {
    const initial = doc.getText().indexOf(anchor);
    const later = anchor.indexOf(name);
    assert.ok(initial >= 0 && later >= 0, anchor);
    return doc.positionAt(initial + later + 1);
}

async function focus(doc, anchor, name) {
    const editor = await vscode.window.showTextDocument(doc);
    if (anchor) {
        const position = cursor(doc, anchor, name);
        editor.selection = new vscode.Selection(position, position);
    }
}

function branchLine(doc, tag) {
    const offset = doc.getText().indexOf('// ' + tag);
    assert.ok(offset >= 0, tag);
    for (let line = doc.positionAt(offset).line - 1; line >= 0; line--) {
        if (/^\s*#(?:if|else)\b/.test(doc.lineAt(line).text)) return line;
    }
    assert.fail('No controlling directive for ' + tag);
}

async function expectInactive(doc, tags) {
    const expected = tags.map(tag => branchLine(doc, tag)).sort((a, b) => a - b);
    const deadline = Date.now() + 10000;
    let actual;
    do {
        const result = await provider('vscode.executeCodeLensProvider', doc, 100);
        actual = result.filter(item => item.command?.command === branchCommand)
            .map(item => item.range.start.line).sort((a, b) => a - b);
        if (JSON.stringify(actual) === JSON.stringify(expected)) return;
        await delay(75);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected, doc.fileName);
}

async function expectDefinition(doc, anchor, name, tag) {
    const locations = await provider('vscode.executeDefinitionProvider', doc, cursor(doc, anchor, name));
    assert.equal(locations.length, 1, name);
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), realpathSync(doc.uri.fsPath), name);
    assert.equal(doc.getText(location.range), name);
    assert.ok(doc.lineAt(location.range.start.line).text.endsWith('// ' + tag), tag);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = file => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', file));
    const [shader, shared, compute, uncertain, math] = await Promise.all([
        'FunctionMacro.shader', 'MacroShared.hlsl', 'FunctionMacro.compute', 'UnknownFunctionMacro.shader', 'MacroMath.hlsl',
    ].map(open));
    const docs = [shader, shared, compute, uncertain, math]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));

    const keywordCall = 'return float4(KeywordValue()';
    await focus(shader, keywordCall, 'KeywordValue');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await expectInactive(shader, ['KEYWORD_ON']);
    await expectDefinition(shader, keywordCall, 'KeywordValue', 'KEYWORD_OFF');
    assert.equal(await command('selectVariant', {groupId, keyword: 'OPTION'}), true);
    await expectInactive(shader, ['KEYWORD_OFF']);
    await expectDefinition(shader, keywordCall, 'KeywordValue', 'KEYWORD_ON');
    assert.equal(await command('selectVariant', {groupId, keyword: ''}), true);
    await expectInactive(shader, ['KEYWORD_ON']);
    await expectDefinition(shader, keywordCall, 'KeywordValue', 'KEYWORD_OFF');

    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    assert.ok(passes.has('Low') && passes.has('High'));
    await focus(shared);
    assert.equal(await command('selectPassContext', {id: passes.get('Low')}), true);
    await expectInactive(shared, ['PASS_HIGH']);
    await expectDefinition(shared, 'return PassValue();', 'PassValue', 'PASS_LOW');
    assert.equal(await command('selectPassContext', {id: passes.get('High')}), true);
    await expectInactive(shared, ['PASS_LOW']);
    await expectDefinition(shared, 'return PassValue();', 'PassValue', 'PASS_HIGH');

    await focus(compute);
    assert.equal(await command('selectComputeKernel', {name: 'LowKernel'}), true);
    await expectInactive(compute, ['KERNEL_HIGH']);
    await expectDefinition(compute, 'Output[id.x] = KernelValue()', 'KernelValue', 'KERNEL_LOW');
    assert.equal(await command('selectComputeKernel', {name: 'HighKernel'}), true);
    await expectInactive(compute, ['KERNEL_LOW']);
    await expectDefinition(compute, 'Output[id.x] = KernelValue()', 'KernelValue', 'KERNEL_HIGH');
    assert.equal(await command('selectComputeKernel', {}), true);
    await expectInactive(compute, []);

    await focus(uncertain, 'return float4(MaybeMetal()', 'MaybeMetal');
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal'}), true);
    await expectInactive(uncertain, ['METAL_OFF']);
    await expectDefinition(uncertain, 'return float4(MaybeMetal()', 'MaybeMetal', 'METAL_ON');
    assert.equal(await command('selectVariantTarget', {graphicsApi: null}), true);
    await expectInactive(uncertain, []);

    for (const [doc, version, original] of docs) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK fixed-arity function macro alias/wrapper expansion, conservative calls and selected Shader/Compute contexts');
};
