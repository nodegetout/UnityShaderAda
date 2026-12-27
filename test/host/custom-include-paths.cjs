const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const setting = 'includeSearchPaths';

function at(doc, anchor, text) {
    const offset = doc.getText().indexOf(anchor);
    const within = anchor.indexOf(text);
    assert.ok(offset >= 0 && within >= 0, anchor);
    return doc.positionAt(offset + within);
}

async function provider(name, doc, position) {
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
                throw new Error(name + ' repeatedly canceled at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
            await delay(125 * attempt);
        }
    }
}
async function expectDefinition(doc, position, uri, expectedText) {
    const expected = realpathSync(uri.fsPath);
    const deadline = Date.now() + 10000;
    let locations;
    do {
        locations = await provider('vscode.executeDefinitionProvider', doc, position) ?? [];
        if (locations.length === 1 && realpathSync(locations[0].uri.fsPath) === expected) break;
        await delay(80);
    } while (Date.now() < deadline);
    assert.equal(locations.length, 1, doc.fileName + ':' + (position.line + 1));
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), expected);
    if (expectedText) {
        const target = await vscode.workspace.openTextDocument(location.uri);
        assert.match(target.lineAt(location.range.start.line).text, expectedText);
    }
}
async function expectCompletion(doc, position, label, kind) {
    const response = await provider('vscode.executeCompletionItemProvider', doc, position);
    assert.ok(response?.items.some(item => item.kind === kind &&
        (typeof item.label === 'string' ? item.label : item.label.label) === label), label);
}

exports.run = async () => {
    const folders = new Map(vscode.workspace.workspaceFolders.map(folder => [folder.name, folder.uri]));
    assert.ok(folders.has('ProjectA') && folders.has('ProjectB'));
    const asset = (project, name) => vscode.Uri.joinPath(folders.get(project), 'Assets', name);
    const open = (project, name) => vscode.workspace.openTextDocument(asset(project, name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const a = await open('ProjectA', 'CustomIncludePaths.shader');
    const b = await open('ProjectB', 'CustomIncludePaths.shader');
    const nativeFiles = [a.uri, b.uri, ...['ProjectA', 'ProjectB'].flatMap(project =>
        ['FallbackPrimary/Shared/Feature.hlsl', 'FallbackSecondary/Shared/Feature.hlsl'].map(name => asset(project, name)))];
    const original = nativeFiles.map(uri => [uri.fsPath, readFileSync(uri.fsPath)]);
    const configuration = doc => vscode.workspace.getConfiguration('unityShaderAda', doc.uri);
    assert.deepEqual(configuration(a).get(setting), ['Assets/FallbackPrimary', 'Assets/FallbackSecondary']);
    assert.deepEqual(configuration(b).get(setting), ['Assets/FallbackPrimary', 'Assets/FallbackSecondary']);

    const call = doc => at(doc, 'return IncludeTint();', 'IncludeTint').translate(0, 1);
    const path = doc => at(doc, '#include "Shared/Feature.hlsl"', 'Shared/').translate(0, 1);
    const target = async (doc, graphicsApi) => {
        const editor = await vscode.window.showTextDocument(doc);
        const caret = call(doc);
        editor.selection = new vscode.Selection(caret, caret);
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi}), true);
    };
    async function expectFallback(doc, project, leaf) {
        const uri = asset(project, 'Fallback' + leaf + '/Shared/Feature.hlsl');
        await expectDefinition(doc, path(doc), uri);
        await expectDefinition(doc, call(doc), uri, new RegExp(leaf.toUpperCase() + '_FEATURE'));
    }

    await target(a, 'metal');
    await expectDefinition(a, call(a), asset('ProjectA', 'FallbackPrimary/Shared/Feature.hlsl'), /PRIMARY_FEATURE/);
    await target(a, 'vulkan');
    await expectFallback(a, 'ProjectA', 'Primary');
    await expectCompletion(a, path(a), 'Shared/', vscode.CompletionItemKind.Folder);
    await expectCompletion(a, at(a, '#include "Shared/Feature.hlsl"', 'Feature.hlsl').translate(0, 2),
        'Feature.hlsl', vscode.CompletionItemKind.File);

    await target(b, 'vulkan');
    await expectFallback(b, 'ProjectB', 'Primary');
    const secondary = asset('ProjectA', 'FallbackSecondary').fsPath;
    await configuration(a).update(setting, [secondary, 'Assets/FallbackPrimary'], vscode.ConfigurationTarget.WorkspaceFolder);
    assert.deepEqual(configuration(a).get(setting), [secondary, 'Assets/FallbackPrimary']);
    assert.deepEqual(configuration(b).get(setting), ['Assets/FallbackPrimary', 'Assets/FallbackSecondary']);
    await expectFallback(a, 'ProjectA', 'Secondary');
    await expectFallback(b, 'ProjectB', 'Primary');

    await target(a, 'metal');
    await expectDefinition(a, call(a), asset('ProjectA', 'FallbackPrimary/Shared/Feature.hlsl'), /PRIMARY_FEATURE/);

    const local = await open('ProjectA', 'Local/LocalProbe.hlsl');
    await expectDefinition(local, path(local), asset('ProjectA', 'Local/Shared/Feature.hlsl'));
    await expectDefinition(local, at(local, 'return LocalFeature();', 'LocalFeature').translate(0, 1),
        asset('ProjectA', 'Local/Shared/Feature.hlsl'));

    const excluded = await open('ProjectA', 'Restricted/Deep/Excluded.hlsl');
    await vscode.window.showTextDocument(excluded);
    const blocked = ['Assets/Fake/OnlyAsset.hlsl', 'Packages/com.example.only/OnlyPackage.hlsl', '../OnlyParent.hlsl'];
    for (const specifier of blocked) {
        assert.deepEqual(await provider('vscode.executeDefinitionProvider', excluded,
            at(excluded, '#include "' + specifier + '"', specifier).translate(0, 1)) ?? [], [], specifier);
    }
    const deadline = Date.now() + 10000;
    const reported = () => vscode.languages.getDiagnostics(excluded.uri)
        .filter(issue => issue.source === 'UnityShaderAda' && /Include could not be resolved/.test(issue.message));
    while (reported().length < blocked.length && Date.now() < deadline) await delay(80);
    for (const specifier of blocked)
        assert.ok(reported().some(issue => issue.message.endsWith(specifier)), 'Expected missing include warning: ' + specifier);

    assert.equal(a.isDirty, false);
    assert.equal(b.isDirty, false);
    for (const [file, originalBytes] of original) assert.deepEqual(readFileSync(file), originalBytes, file);
    console.log('ADA_CHECK custom include F12, function navigation, folder/file completion and independent workspace-folder search orders');
};
