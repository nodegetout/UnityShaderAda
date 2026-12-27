const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const command = (name, data) => vscode.commands.executeCommand('unityShaderAda.' + name, data);
const group = (...names) => JSON.stringify(['multi_compile_local', [...names].sort(), true]);
const branchCommand = 'unityShaderAda.configureInactiveBranch';
const actionCommand = 'unityShaderAda.setVariantKeyword';

async function provider(name, doc, context, ...args) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, doc.uri, ...args);
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(name + ' repeatedly canceled for ' + doc.fileName + ' [' + context + ']', {cause: error});
            await delay(125 * attempt);
        }
    }
}

function marker(doc, tag) {
    const offset = doc.getText().indexOf('// ' + tag);
    assert.ok(offset >= 0, tag);
    const line = doc.lineAt(doc.positionAt(offset).line);
    return new vscode.Position(line.lineNumber, line.firstNonWhitespaceCharacterIndex + 1);
}
function branch(doc, tag) {
    for (let line = marker(doc, tag).line - 1; line >= 0; line--) {
        if (/^\s*#\s*(?:if|ifdef|ifndef|elif|else)\b/.test(doc.lineAt(line).text)) return line;
    }
    assert.fail('Missing branch for ' + tag);
}
async function focus(doc, tag) {
    const editor = await vscode.window.showTextDocument(doc, {preview: false});
    if (tag) {
        const caret = marker(doc, tag);
        editor.selection = new vscode.Selection(caret, caret);
    }
    return editor;
}
async function choose(groupId, keyword) {
    assert.equal(await command('selectVariant', {groupId, keyword}), true);
}
async function expectBranches(doc, passId, tags) {
    const expected = tags.map(tag => branch(doc, tag)).sort((a, b) => a - b);
    const deadline = Date.now() + 10000;
    let actual;
    do {
        const items = await provider('vscode.executeCodeLensProvider', doc,
            passId + ' → ' + (tags.join(', ') || '(no branch lenses)'), 100) ?? [];
        actual = items.filter(item => item.command?.command === branchCommand && item.command.arguments[0].passId === passId)
            .map(item => item.range.start.line).sort((a, b) => a - b);
        if (JSON.stringify(actual) === JSON.stringify(expected)) return;
        await delay(75);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected, doc.fileName + ' ' + passId);
}
async function definition(doc, symbol, expectedTag) {
    const offset = doc.getText().lastIndexOf(symbol + '()');
    assert.ok(offset >= 0, symbol);
    const deadline = Date.now() + 8000;
    let actual;
    do {
        const occurrences = await provider('vscode.executeDefinitionProvider', doc,
            symbol + ' → ' + expectedTag, doc.positionAt(offset + 1)) ?? [];
        actual = occurrences.filter(item => realpathSync(item.uri.fsPath) === realpathSync(doc.uri.fsPath))
            .map(item => doc.lineAt(item.range.start.line).text);
        if (actual.length === 1 && actual[0].includes(expectedTag)) return;
        await delay(75);
    } while (Date.now() < deadline);
    assert.fail(symbol + ' expected ' + expectedTag + ', got ' + actual.join(', '));
}
async function expectTarget(doc, tag) {
    const position = marker(doc, tag);
    const completion = await provider('vscode.executeCompletionItemProvider', doc,
        'target macros at ' + tag, position);
    const macros = (completion?.items ?? []).filter(item => item.detail === 'HLSL macro')
        .map(item => typeof item.label === 'string' ? item.label : item.label.label);
    for (const name of ['SHADER_API_METAL', 'SHADER_API_DESKTOP', 'SHADER_STAGE_FRAGMENT'])
        assert.ok(macros.includes(name), 'Missing saved target macro ' + name);
    assert.ok(!macros.includes('SHADER_STAGE_VERTEX'));
}
async function enableScratch(doc, keyword) {
    const expression = new RegExp('#pragma multi_compile_local _ FIRST SECOND');
    const match = expression.exec(doc.getText());
    const position = doc.positionAt(match.index + match[0].indexOf(keyword) + 1);
    const range = new vscode.Range(position, position);
    const actions = await provider('vscode.executeCodeActionProvider', doc,
        'enable ' + keyword, range, vscode.CodeActionKind.QuickFix.value) ?? [];
    const action = actions.find(item => item.title === "Enable shader keyword '" + keyword + "'" &&
        item.command?.command === actionCommand);
    assert.ok(action, keyword);
    assert.equal(await vscode.commands.executeCommand(action.command.command, ...action.command.arguments), true);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = (project, name) => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, project, 'Assets', name));
    const a = await open('ProjectA', 'VariantBranchLens.shader');
    const b = await open('ProjectB', 'VariantBranchLens.shader');
    const include = await open('ProjectA', 'BranchLensShared.hlsl');
    const compute = await open('ProjectA', 'ResetKeywords.compute');
    const scratch = await open('ProjectA', 'ResetScratch.shader');
    const originals = [a, b, include, compute, scratch].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const {shaderPasses} = require(join(extension.extensionPath, 'out/passContexts'));
    const pass = (doc, name) => {
        const match = shaderPasses(doc.uri.fsPath, doc.getText()).find(item => item.passName === name);
        assert.ok(match, name);
        return match.id;
    };
    const aFirst = pass(a, 'LensA');
    const aSecond = pass(a, 'LensB');
    const bFirst = pass(b, 'LensA');
    const suppressed = pass(scratch, 'Suppressed');
    const staticPass = pass(scratch, 'StaticOnly');
    const feature = group('FEATURE_ON');
    const computeFeature = group('RESET_FEATURE');

    await focus(b, 'LENS_A_ON');
    await choose(feature, 'FEATURE_ON');
    await expectBranches(b, bFirst, ['LENS_A_OFF']);
    await focus(a, 'LENS_A_ON');
    await choose(feature, 'FEATURE_ON');
    assert.equal(await command('selectVariantTarget', {graphicsApi: 'metal', platformClass: 'desktop', stage: 'fragment'}), true);
    await expectBranches(a, aFirst, ['LENS_A_OFF']);
    await focus(a, 'LENS_B_ON');
    await choose(feature, 'FEATURE_ON');
    await choose(feature, '');
    await expectBranches(a, aSecond, ['LENS_B_ON']);

    await focus(scratch, 'SUPPRESSED');
    await enableScratch(scratch, 'FIRST');
    await enableScratch(scratch, 'SECOND');
    await expectBranches(scratch, suppressed, ['SUPPRESSED_SECOND', 'SUPPRESSED_NONE']);
    await focus(scratch, 'STATIC_ONLY');
    await choose(feature, 'FEATURE_ON');
    await expectBranches(scratch, staticPass, ['STATIC_OFF']);
    assert.equal(await command('selectVariant', {mode: 'static'}), true);
    await expectBranches(scratch, staticPass, []);

    await focus(compute);
    for (const [name, sentinel] of [['ResetFirst', 'RESET_FIRST_SENTINEL'], ['ResetSecond', 'RESET_SECOND_SENTINEL']]) {
        assert.equal(await command('selectComputeKernel', {name}), true);
        await choose(computeFeature, 'RESET_FEATURE');
        await definition(compute, 'KernelSentinel', sentinel);
        await definition(compute, 'FeatureValue', 'RESET_FEATURE_ON');
    }

    await focus(include, 'SHARED_ON');
    assert.equal(await command('selectPassContext', {id: aFirst}), true);
    await expectBranches(include, aFirst, ['SHARED_OFF']);
    await expectTarget(include, 'SHARED_ON');

    const shaderTabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab =>
        tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === a.uri.toString());
    assert.ok(shaderTabs().length, 'Expected the A shader tab before closing');
    assert.ok(await vscode.window.tabGroups.close(shaderTabs()));
    assert.deepEqual(shaderTabs(), []);
    await focus(include, 'SHARED_ON');

    assert.equal(await command('resetProjectVariantKeywords'), 5);
    assert.equal(await command('resetProjectVariantKeywords'), 0);
    await expectBranches(include, aFirst, ['SHARED_ON']);
    await expectTarget(include, 'SHARED_OFF');
    await expectBranches(b, bFirst, ['LENS_A_OFF']);

    await focus(compute);
    await definition(compute, 'KernelSentinel', 'RESET_SECOND_SENTINEL');
    await definition(compute, 'FeatureValue', 'RESET_FEATURE_OFF');
    assert.equal(await command('selectComputeKernel', {name: 'ResetFirst'}), true);
    await definition(compute, 'KernelSentinel', 'RESET_FIRST_SENTINEL');
    await definition(compute, 'FeatureValue', 'RESET_FEATURE_OFF');
    await expectBranches(scratch, suppressed, ['SUPPRESSED_FIRST', 'SUPPRESSED_SECOND']);
    await expectBranches(scratch, staticPass, []);

    const reopened = await open('ProjectA', 'VariantBranchLens.shader');
    await focus(reopened, 'LENS_A_ON');
    await expectBranches(reopened, aFirst, ['LENS_A_ON']);
    await expectBranches(reopened, aSecond, ['LENS_B_ON']);

    await focus(include, 'SHARED_OFF');
    const bOrigin = {uri: b.uri.toString(), position: marker(b, 'LENS_A_ON')};
    assert.equal(await command('resetProjectVariantKeywords', bOrigin), 1);
    assert.equal(await command('resetProjectVariantKeywords', bOrigin), 0);
    await expectBranches(b, bFirst, ['LENS_A_ON']);
    await expectBranches(include, aFirst, ['SHARED_ON']);
    await expectTarget(include, 'SHARED_OFF');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK Unity project keyword reset preserves Pass, Kernel, target, static mode and the other project');
};
