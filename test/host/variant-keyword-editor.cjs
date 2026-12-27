const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const setKeyword = 'unityShaderAda.setVariantKeyword';
const groupId = JSON.stringify(['multi_compile_local', ['FIRST', 'SECOND'], true]);
const branches = ['both', 'FIRST', 'SECOND', 'none'];
const configureBranch = 'unityShaderAda.configureInactiveBranch';

function locate(doc, pass, pattern, token) {
    const region = pass.segments[0];
    const match = pattern.exec(region.text);
    assert.ok(match, pass.passName + ': ' + pattern);
    const relative = token ? match[0].lastIndexOf(token) : match[0].indexOf('#');
    assert.ok(relative >= 0, token);
    return doc.positionAt(region.offset + match.index + relative);
}

async function suggestions(doc, position) {
    const range = new vscode.Range(position, position);
    return (await vscode.commands.executeCommand(
        'vscode.executeCodeActionProvider', doc.uri, range, vscode.CodeActionKind.QuickFix.value) ?? [])
        .filter(action => action.command?.command === setKeyword);
}

async function keywordAction(doc, pass, keyword, enable, from, promote = false) {
    const position = locate(doc, pass, from === 'pragma'
        ? /#pragma multi_compile_local _ [^\r\n]+/
        : new RegExp('#elif defined\\(' + keyword + '\\)'), keyword);
    const title = promote ? "Make shader keyword '" + keyword + "' active" :
        (enable ? 'Enable' : 'Disable') + " shader keyword '" + keyword + "'";
    const deadline = Date.now() + 8000;
    let offered;
    do {
        offered = await suggestions(doc, position.translate(0, 1));
        const action = offered.find(item => item.title === title);
        if (action) {
            assert.equal(action.kind?.value, vscode.CodeActionKind.QuickFix.value);
            assert.equal(action.command.arguments.length, 1);
            const [target] = action.command.arguments;
            assert.equal(target.uri, doc.uri.toString());
            assert.equal(target.version, doc.version);
            assert.equal(target.passId, pass.id);
            assert.equal(target.groupId, groupId);
            assert.equal(target.keyword, keyword);
            assert.equal(target.enable, enable);
            assert.equal(target.promote === true, promote);
            return action;
        }
        await delay(80);
    } while (Date.now() < deadline);
    assert.fail(title + ' in ' + pass.passName + ' from ' + from + '; offered: ' + offered.map(item => item.title).join(', '));
}

function execute(action) {
    return vscode.commands.executeCommand(action.command.command, ...action.command.arguments);
}

async function checkActive(doc, pass, active) {
    const locations = new Map([
        ['both', locate(doc, pass, /#if defined\(FIRST\) && defined\(SECOND\)/).line],
        ['FIRST', locate(doc, pass, /#elif defined\(FIRST\)/).line],
        ['SECOND', locate(doc, pass, /#elif defined\(SECOND\)/).line],
        ['none', locate(doc, pass, /#else\b/).line],
    ]);
    const expected = branches.filter(branch => branch !== active).map(branch => locations.get(branch)).sort((a, b) => a - b);
    const deadline = Date.now() + 10000;
    let actual;
    do {
        const result = await vscode.commands.executeCommand('vscode.executeCodeLensProvider', doc.uri, 100) ?? [];
        actual = result.filter(lens => lens.command?.command === configureBranch && lens.command.arguments[0].passId === pass.id)
            .map(lens => lens.range.start.line).sort((a, b) => a - b);
        if (JSON.stringify(actual) === JSON.stringify(expected)) return;
        await delay(80);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected, pass.passName + ' should have active branch ' + active);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'KeywordConflicts.shader');
    const doc = await vscode.workspace.openTextDocument(uri);
    const original = readFileSync(uri.fsPath);
    const editor = await vscode.window.showTextDocument(doc);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const passes = new Map(shaderPasses(uri.fsPath, doc.getText()).map(pass => [pass.passName, pass]));
    const firstOrder = passes.get('FirstOrder');
    const secondOrder = passes.get('SecondOrder');
    assert.ok(firstOrder && secondOrder);

    async function reset(pass) {
        const position = locate(doc, pass, /#pragma multi_compile_local _ [^\r\n]+/);
        editor.selection = new vscode.Selection(position, position);
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {mode: 'default'}), true);
        await checkActive(doc, pass, 'none');
    }
    async function choose(pass, keyword, enable, from) {
        assert.equal(await execute(await keywordAction(doc, pass, keyword, enable, from)), true);
    }
    async function permutations(pass, winner, loser, other, otherActive) {
        for (const [first, second] of [[winner, loser], [loser, winner]]) {
            await choose(pass, first, true, 'pragma');
            await checkActive(doc, pass, first);
            await choose(pass, second, true, 'condition');
            await checkActive(doc, pass, winner);
            await checkActive(doc, other, otherActive);
            await choose(pass, winner, false, 'condition');
            await checkActive(doc, pass, loser);
            await choose(pass, loser, false, 'pragma');
            await checkActive(doc, pass, 'none');
        }
    }

    await reset(firstOrder);
    await reset(secondOrder);
    await choose(firstOrder, 'FIRST', true, 'pragma');
    await choose(firstOrder, 'SECOND', true, 'condition');
    await checkActive(doc, firstOrder, 'FIRST');
    await keywordAction(doc, firstOrder, 'SECOND', false, 'condition');
    const promote = await keywordAction(doc, firstOrder, 'SECOND', true, 'condition', true);
    assert.equal(await execute(promote), true);
    await checkActive(doc, firstOrder, 'SECOND');
    await keywordAction(doc, firstOrder, 'FIRST', true, 'pragma');
    await checkActive(doc, secondOrder, 'none');
    await choose(firstOrder, 'SECOND', false, 'condition');
    await checkActive(doc, firstOrder, 'none');

    await permutations(firstOrder, 'FIRST', 'SECOND', secondOrder, 'none');
    await choose(firstOrder, 'FIRST', true, 'condition');
    await permutations(secondOrder, 'SECOND', 'FIRST', firstOrder, 'FIRST');
    await checkActive(doc, firstOrder, 'FIRST');
    await choose(firstOrder, 'FIRST', false, 'pragma');
    await checkActive(doc, firstOrder, 'none');

    const stale = await keywordAction(doc, firstOrder, 'FIRST', true, 'condition');
    const line = locate(doc, firstOrder, /#if defined\(FIRST\) && defined\(SECOND\)/).line;
    const start = new vscode.Position(line, 0);
    const lineText = '                // FIRST SECOND\n';
    try {
        assert.ok(await editor.edit(edit => edit.insert(start, lineText)));
        assert.equal(await execute(stale), false, 'An action from the earlier source version must be refused');
        const commented = start.translate(0, lineText.indexOf('FIRST') + 1);
        assert.deepEqual(await suggestions(doc, commented), [], 'Keyword text in a comment must not offer an action');
    } finally {
        if (doc.lineAt(line).text === lineText.trimEnd()) {
            assert.ok(await editor.edit(edit => edit.delete(new vscode.Range(start, start.translate(1)))));
        }
    }
    await checkActive(doc, firstOrder, 'none');
    await checkActive(doc, secondOrder, 'none');
    assert.equal(doc.getText(), original.toString());
    assert.deepEqual(readFileSync(uri.fsPath), original);
    console.log('ADA_CHECK pragma and condition keyword actions, declaration-order priority, independent Pass state, and stale action rejection');
};
