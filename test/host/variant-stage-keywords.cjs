const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const configureBranch = 'unityShaderAda.configureInactiveBranch';
const vertex = 'VERTEX_FEATURE';
const fragment = 'FRAGMENT_FEATURE';
const commands = (name, data) => vscode.commands.executeCommand('unityShaderAda.' + name, data);

function branchLines(doc, keyword) {
    const pattern = new RegExp('^[ \\t]*#if defined\\(' + keyword + '\\)', 'gm');
    return Array.from(doc.getText().matchAll(pattern), match => doc.positionAt(match.index).line);
}

async function expectInactive(doc, keywords, context) {
    const expected = keywords.flatMap(keyword => branchLines(doc, keyword)).sort((a, b) => a - b);
    const deadline = Date.now() + 10000;
    let result;
    let actual;
    do {
        result = (await vscode.commands.executeCommand('vscode.executeCodeLensProvider', doc.uri, 100) ?? [])
            .filter(lens => lens.command?.command === configureBranch);
        actual = result.map(lens => lens.range.start.line).sort((a, b) => a - b);
        if (JSON.stringify(actual) === JSON.stringify(expected)) break;
        await delay(80);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected, context);
    for (const lens of result) {
        const [target] = lens.command.arguments;
        assert.equal(target.uri, doc.uri.toString());
        assert.equal(target.version, doc.version);
        assert.equal(target.branch.line, lens.range.start.line);
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'StageKeywords.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    const original = readFileSync(uri.fsPath);
    const version = doc.version;
    const editor = await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    assert.equal(branchLines(doc, vertex).length, 2);
    assert.equal(branchLines(doc, fragment).length, 2);
    const caret = doc.positionAt(doc.getText().indexOf('#pragma multi_compile_local_vertex'));
    editor.selection = new vscode.Selection(caret, caret);
    const selectKeyword = async (stage, name, enabled = true) => assert.equal(await commands('selectVariant', {
        groupId: JSON.stringify(['multi_compile_local_' + stage, [name], true]),
        keyword: enabled ? name : '',
    }), true);
    const target = async (graphicsApi, stage, inactive) => {
        assert.equal(await commands('selectVariantTarget', {graphicsApi, stage}), true);
        await expectInactive(doc, inactive, (graphicsApi ?? 'unset API') + ' ' + stage);
    };

    assert.equal(await commands('selectVariant', {mode: 'default'}), true);
    await selectKeyword('vertex', vertex);
    await selectKeyword('fragment', fragment);
    await target('metal', 'vertex', [fragment]);
    await target('metal', 'fragment', [vertex]);
    await selectKeyword('fragment', fragment, false);
    await expectInactive(doc, [vertex, fragment], 'Metal fragment with only the vertex keyword selected');
    await selectKeyword('fragment', fragment);

    for (const api of ['vulkan', 'glcore', 'gles3']) {
        await target(api, 'vertex', []);
        await target(api, 'fragment', []);
    }

    await target('metal', 'vertex', [fragment]);
    await target(null, 'vertex', []);
    await target('metal', 'vertex', [fragment]);
    assert.equal(doc.version, version);
    assert.equal(doc.isDirty, false);
    assert.equal(doc.getText(), original.toString());
    assert.deepEqual(readFileSync(uri.fsPath), original);
    console.log('ADA_CHECK stage keyword analysis across Metal, Vulkan, OpenGL, GLES and unset API with unchanged source');
};
