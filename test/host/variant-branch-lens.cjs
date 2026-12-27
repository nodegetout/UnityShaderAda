const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const title = 'Inactive in this variant · Configure variant';
const configure = 'unityShaderAda.configureInactiveBranch';
const groupId = JSON.stringify(['multi_compile_local', ['FEATURE_ON'], true]);
const command = (name, options) => vscode.commands.executeCommand('unityShaderAda.' + name, options);

function marker(doc, tag) {
    const offset = doc.getText().indexOf('// ' + tag);
    assert.ok(offset >= 0, tag);
    return doc.positionAt(offset);
}

function branchLine(doc, tag) {
    for (let line = marker(doc, tag).line - 1; line >= 0; line--) {
        if (/^\s*#\s*(?:if|ifdef|ifndef|elif|else)\b/.test(doc.lineAt(line).text)) return line;
    }
    assert.fail('Missing preprocessor branch for ' + tag);
}

function focus(editor, tag) {
    const caret = marker(editor.document, tag);
    editor.selection = new vscode.Selection(caret, caret);
}

async function lenses(doc, expected, absent = []) {
    const lines = new Map(expected.map(([tag, passId]) => [branchLine(doc, tag), passId]));
    const forbidden = new Set(absent.map(tag => branchLine(doc, tag)));
    const deadline = Date.now() + 10000;
    let result;
    do {
        result = (await vscode.commands.executeCommand('vscode.executeCodeLensProvider', doc.uri, 100) ?? [])
            .filter(lens => lens.command?.command === configure);
        if ([...lines.keys()].every(line => result.some(lens => lens.range.start.line === line)) &&
            !result.some(lens => forbidden.has(lens.range.start.line))) break;
        await delay(70);
    } while (Date.now() < deadline);

    const output = new Map();
    for (const [line, passId] of lines) {
        const matches = result.filter(lens => lens.range.start.line === line);
        assert.equal(matches.length, 1, doc.fileName + ' line ' + (line + 1));
        const [lens] = matches;
        assert.equal(lens.command.title, title);
        assert.equal(lens.command.arguments.length, 1);
        const [target] = lens.command.arguments;
        assert.equal(target.uri, doc.uri.toString());
        assert.equal(target.version, doc.version);
        assert.equal(target.branch.line, line);
        assert.equal(typeof target.position.line, 'number');
        assert.equal(typeof target.position.character, 'number');
        if (passId) assert.equal(target.passId, passId);
        output.set(line, lens);
    }
    for (const line of forbidden) {
        assert.ok(!result.some(lens => lens.range.start.line === line), doc.fileName + ' line ' + (line + 1));
    }
    return output;
}

function activate(lens, keyword) {
    return vscode.commands.executeCommand(lens.command.command, ...lens.command.arguments, {groupId, keyword});
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('VariantBranchLens.shader');
    const include = await open('BranchLensShared.hlsl');
    const compute = await open('BranchLensCompute.compute');
    const original = new Map([shader, include, compute].map(doc => [doc, readFileSync(doc.uri.fsPath)]));
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(shader.uri.fsPath, shader.getText()).map(pass => [pass.passName, pass.id]));
    const passA = passes.get('LensA');
    const passB = passes.get('LensB');
    assert.ok(passA && passB && passA !== passB);

    const shaderEditor = await vscode.window.showTextDocument(shader);
    focus(shaderEditor, 'LENS_A_ON');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    const aLens = (await lenses(shader, [['LENS_A_ON', passA]], ['LENS_A_OFF'])).get(branchLine(shader, 'LENS_A_ON'));

    focus(shaderEditor, 'LENS_B_ON');
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await lenses(shader, [['LENS_B_ON', passB]], ['LENS_B_OFF']);
    assert.equal(await activate(aLens, 'FEATURE_ON'), true, 'Lens must use its own Pass when the caret is in LensB');
    await lenses(shader, [['LENS_B_ON', passB]], ['LENS_B_OFF']);
    focus(shaderEditor, 'LENS_A_OFF');
    await lenses(shader, [['LENS_A_OFF', passA]], ['LENS_A_ON']);
    assert.equal(await activate(aLens, ''), false, 'A lens cannot be reused once its branch is active');

    const includeEditor = await vscode.window.showTextDocument(include);
    focus(includeEditor, 'SHARED_OFF');
    assert.equal(await command('selectPassContext', {id: passA}), true);
    const previousPassLens = (await lenses(include, [['SHARED_OFF', passA]], ['SHARED_ON'])).get(branchLine(include, 'SHARED_OFF'));
    assert.equal(await command('selectPassContext', {id: passB}), true);
    assert.equal(await activate(previousPassLens, ''), false, 'A lens from a previously selected include Pass must be rejected');
    const sharedLens = (await lenses(include, [['SHARED_ON', passB]], ['SHARED_OFF'])).get(branchLine(include, 'SHARED_ON'));
    assert.equal(await activate(sharedLens, 'FEATURE_ON'), true);
    await lenses(include, [['SHARED_OFF', passB]], ['SHARED_ON']);
    assert.equal(await command('selectVariant', {mode: 'static'}), true);
    await lenses(include, [], ['SHARED_OFF', 'SHARED_ON']);

    const activeShader = await vscode.window.showTextDocument(shader);
    focus(activeShader, 'LENS_A_OFF');
    const stale = (await lenses(shader, [['LENS_A_OFF', passA]], ['LENS_A_ON'])).get(branchLine(shader, 'LENS_A_OFF'));
    const end = shader.positionAt(shader.getText().length);
    assert.ok(await activeShader.edit(edit => edit.insert(end, '\n// transient source version')));
    assert.equal(await activate(stale, ''), false, 'A CodeLens from an earlier document version must be rejected');
    assert.ok(await activeShader.edit(edit => edit.delete(new vscode.Range(end, shader.positionAt(shader.getText().length)))));
    await lenses(shader, [['LENS_A_OFF', passA]], ['LENS_A_ON']);

    const computeEditor = await vscode.window.showTextDocument(compute);
    focus(computeEditor, 'COMPUTE_ON');
    assert.equal(await command('selectComputeKernel', {name: 'CSMain'}), true);
    assert.equal(await command('selectVariant', {mode: 'default'}), true);
    await lenses(compute, [['COMPUTE_ON']], ['COMPUTE_OFF', 'UNKNOWN_ON', 'UNKNOWN_OFF']);

    for (const [doc, bytes] of original) {
        assert.equal(doc.getText(), bytes.toString());
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK inactive branch CodeLens anchors and switches the intended Pass, honors static/unknown branches, and rejects stale versions');
};
