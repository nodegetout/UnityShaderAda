const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const groupId = JSON.stringify(['multi_compile_local', ['HEADER_ON'], true]);
const command = (name, args) => vscode.commands.executeCommand('unityShaderAda.' + name, args);

function token(doc, anchor, name) {
    const start = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(name);
    assert.ok(start >= 0 && inner >= 0, anchor);
    return new vscode.Range(doc.positionAt(start + inner), doc.positionAt(start + inner + name.length));
}
function markedLine(doc, tag) {
    const index = doc.getText().indexOf('// ' + tag);
    assert.ok(index >= 0, tag);
    return doc.lineAt(doc.positionAt(index).line).text.trim();
}

async function provider(name, doc, position) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, doc.uri, position) ?? [];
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
}

async function focus(doc, marker) {
    const editor = await vscode.window.showTextDocument(doc);
    const caret = token(doc, markedLine(doc, marker), 'HeaderFlag').start.translate(0, 1);
    editor.selection = new vscode.Selection(caret, caret);
}

async function definition(doc, anchor, name, target, selectedTag) {
    const range = token(doc, anchor, name);
    const expectedPath = realpathSync(target.uri.fsPath);
    const deadline = Date.now() + 8000;
    let locations;
    do {
        locations = await provider('vscode.executeDefinitionProvider', doc, range.start.translate(0, 1));
        if (locations.length === 1 && realpathSync(locations[0].uri.fsPath) === expectedPath &&
            (!selectedTag || target.lineAt(locations[0].range.start.line).text.endsWith('// ' + selectedTag))) break;
        await delay(80);
    } while (Date.now() < deadline);
    assert.equal(locations.length, 1, anchor);
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), expectedPath);
    if (selectedTag) {
        assert.equal(target.getText(location.range), 'HeaderFlag');
        assert.ok(target.lineAt(location.range.start.line).text.endsWith('// ' + selectedTag), selectedTag);
    } else {
        assert.ok(location.range.start.isEqual(new vscode.Position(0, 0)), anchor);
    }
}

async function checkState(doc, tag, header, flag, value) {
    const anchor = markedLine(doc, tag);
    await definition(doc, anchor, 'HeaderFlag', header, flag ? 'FLAG_ON' : 'FLAG_OFF');
    const model = token(doc, anchor, 'SHADER_TARGET');
    const hovers = await provider('vscode.executeHoverProvider', doc, model.start.translate(0, 1));
    const expectedMacro = new RegExp('^#define SHADER_TARGET ' + value + '$', 'm');
    const hover = hovers.find(item => expectedMacro.test(item.contents.map(content =>
        typeof content === 'string' ? content : content.value).join('\n')));
    assert.ok(hover?.range?.isEqual(model), tag + ' expected exact SHADER_TARGET macro ' + value);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [shader, header] = await Promise.all([open('MacroPragmaIncludes.shader'), open('KeywordTarget.hlsl')]);
    const originals = [shader, header].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    await focus(shader, 'OBJECT_CALL');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await definition(shader, '#include_with_pragmas OBJECT_HEADER', 'OBJECT_HEADER', header);
    await checkState(shader, 'OBJECT_CALL', header, false, 30);
    assert.equal(await command('selectVariant', {groupId, keyword: 'HEADER_ON'}), true);
    await checkState(shader, 'OBJECT_CALL', header, true, 45);

    await focus(shader, 'STRING_CALL');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await definition(shader, '#include_with_pragmas STRINGIFY_EXPAND(HeaderAlias.hlsl)', 'HeaderAlias', header);
    await checkState(shader, 'STRING_CALL', header, false, 30);
    assert.equal(await command('selectVariant', {groupId, keyword: 'HEADER_ON'}), true);
    await checkState(shader, 'STRING_CALL', header, true, 45);
    await checkState(shader, 'OBJECT_CALL', header, true, 45);

    await focus(shader, 'OBJECT_CALL');
    assert.equal(await command('selectVariant', {groupId, keyword: ''}), true);
    await checkState(shader, 'OBJECT_CALL', header, false, 30);
    await checkState(shader, 'STRING_CALL', header, true, 45);

    await focus(shader, 'PLAIN_CALL');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await definition(shader, '#include OBJECT_HEADER', 'OBJECT_HEADER', header);
    await checkState(shader, 'PLAIN_CALL', header, false, 30);
    const legacy = (process.env.ADA_UNITY_VERSION || '6000.7.1f1').startsWith('2022.3.');
    assert.equal(await command('selectVariant', {groupId, keyword: 'HEADER_ON'}), legacy);
    await checkState(shader, 'PLAIN_CALL', header, legacy, legacy ? 45 : 30);

    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK macro pragma include keywords, exact navigation, target previews and legacy ordinary include behavior');
};
