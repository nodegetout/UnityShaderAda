const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const groupId = JSON.stringify(['multi_compile_local', ['WHEN_ON'], true]);
const command = (name, data) => vscode.commands.executeCommand('unityShaderAda.' + name, data);
const invoke = async (name, doc, position) => {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, doc.uri, position);
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(name + ' canceled at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
            await delay(125 * attempt);
        }
    }
};

function token(doc, anchor, name) {
    const start = doc.getText().indexOf(anchor);
    const relative = anchor.indexOf(name);
    assert.ok(start >= 0 && relative >= 0, anchor);
    return new vscode.Range(doc.positionAt(start + relative), doc.positionAt(start + relative + name.length));
}
function hoverText(item) {
    return item.contents.map(content => typeof content === 'string' ? content : content.value).join('\n');
}

async function focus(doc, functionName) {
    const editor = await vscode.window.showTextDocument(doc);
    const caret = token(doc, 'return float4(' + functionName + '()', functionName).start.translate(0, 1);
    editor.selection = new vscode.Selection(caret, caret);
}

async function checkTarget(doc, condition, number) {
    const marker = token(doc, condition, 'SHADER_TARGET');
    const items = await invoke('vscode.executeHoverProvider', doc, marker.start.translate(0, 2)) ?? [];
    const rendered = items.find(item => new RegExp('^#define SHADER_TARGET ' + number + '$', 'm').test(hoverText(item)));
    assert.ok(rendered, 'Missing exact preview macro value ' + number + ': ' + items.map(hoverText).join('\n'));
    assert.ok(rendered.range?.isEqual(marker), 'Hover must cover exactly SHADER_TARGET');
    const completion = await invoke('vscode.executeCompletionItemProvider', doc, marker.start.translate(0, 3));
    assert.ok(completion?.items.some(item =>
        (typeof item.label === 'string' ? item.label : item.label.label) === 'SHADER_TARGET' &&
        item.detail === 'HLSL macro'), 'Expected SHADER_TARGET in #if macro completion');
}

async function checkDefinition(doc, anchor, name, number) {
    const query = token(doc, anchor, name);
    const locations = await invoke('vscode.executeDefinitionProvider', doc, query.start.translate(0, 1)) ?? [];
    assert.equal(locations.length, 1, name + ' must have one selected definition');
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), realpathSync(doc.uri.fsPath));
    assert.equal(doc.getText(location.range), name);
    assert.match(doc.lineAt(location.range.start.line).text, new RegExp('return ' + number + '\\.0;'));
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, shared, pragmas, uncertain, directive, compute] = await Promise.all([
        'ExplicitTargets.shader', 'SharedTarget.hlsl', 'TargetPragmas.hlsl', 'UncertainTarget.shader',
        'DefinedTarget.shader', 'ComputeTarget.compute'
    ].map(open));
    const originals = [shader, shared, pragmas, uncertain, directive, compute].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    assert.ok(passes.has('TargetA') && passes.has('TargetB'));

    await focus(shader, 'EmbeddedA');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await checkDefinition(shader, 'return float4(EmbeddedA()', 'EmbeddedA', 30);
    await checkTarget(shader, '#if SHADER_TARGET >= 45', 30);
    assert.equal(await command('selectVariant', {groupId, keyword: 'WHEN_ON'}), true);
    await checkDefinition(shader, 'return float4(EmbeddedA()', 'EmbeddedA', 45);
    await checkTarget(shader, '#if SHADER_TARGET >= 45', 45);

    await focus(shader, 'EmbeddedB');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await checkDefinition(shader, 'return float4(EmbeddedB()', 'EmbeddedB', 35);
    await checkTarget(shader, '#if SHADER_TARGET == 45', 35);
    assert.equal(await command('selectVariant', {groupId, keyword: 'WHEN_ON'}), true);
    await checkDefinition(shader, 'return float4(EmbeddedB()', 'EmbeddedB', 45);
    await checkTarget(shader, '#if SHADER_TARGET == 45', 45);

    const includeEditor = await vscode.window.showTextDocument(shared);
    const caret = token(shared, 'return SharedModel();', 'SharedModel').start.translate(0, 1);
    includeEditor.selection = new vscode.Selection(caret, caret);
    for (const [name, number] of [['TargetA', 45], ['TargetB', 45]]) {
        assert.equal(await command('selectPassContext', {id: passes.get(name)}), true);
        await checkDefinition(shared, 'return SharedModel();', 'SharedModel', number);
        await checkTarget(shared, '#if SHADER_TARGET == 30', number);
    }
    assert.equal(await command('selectVariant', {groupId, keyword: ''}), true);
    await checkDefinition(shared, 'return SharedModel();', 'SharedModel', 35);
    assert.equal(await command('selectPassContext', {id: passes.get('TargetA')}), true);
    await checkDefinition(shared, 'return SharedModel();', 'SharedModel', 45);

    await focus(uncertain, 'MaybeTarget');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    const unresolved = token(uncertain, '#if SHADER_TARGET >= 50', 'SHADER_TARGET');
    const unknownHovers = await invoke('vscode.executeHoverProvider', uncertain, unresolved.start.translate(0, 2)) ?? [];
    assert.ok(!unknownHovers.some(item => /#define SHADER_TARGET \d+/.test(hoverText(item))),
        'An uncertain target directive should not yield a concrete SHADER_TARGET');
    const lenses = await vscode.commands.executeCommand('vscode.executeCodeLensProvider', uncertain.uri, 100) ?? [];
    assert.ok(!lenses.some(item => item.command?.command === 'unityShaderAda.configureInactiveBranch'),
        'No definitely inactive branch when SHADER_TARGET depends on an unresolved compiler macro');

    await focus(directive, 'DefinedTarget');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await checkDefinition(directive, 'return float4(DefinedTarget()', 'DefinedTarget', 45);
    await checkTarget(directive, '#if SHADER_TARGET >= 45', 45);

    await vscode.window.showTextDocument(compute);
    assert.equal(await command('selectComputeKernel', {name: 'CSMain'}), true);
    await checkDefinition(compute, 'Output[id.x] = ComputeTargetProbe();', 'ComputeTargetProbe', 0);

    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK SHADER_TARGET exact macro hover, completion and F12 across variants, Passes and pragma include');
};
