const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const projectFile = name => vscode.Uri.joinPath(root, name);
    const shader = projectFile('Assets/Preview.shader');
    const include = projectFile('Assets/PreviewColor.hlsl');
    const unrelated = projectFile('Assets/Unrelated.shader');
    const auditFile = projectFile('Temp/UnityShaderAda/v1/auto-refresh-audit.json').fsPath;
    const readAudit = () => JSON.parse(readFileSync(auditFile, 'utf8'));
    const previewTabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab => tab.label === 'Unity Shader Preview');
    const render = 'unityShaderAda.previewShaderPass';

    async function waitForRender(previous, rgba) {
        const until = Date.now() + 12000;
        let audit = readAudit();
        while (previous === audit.id && Date.now() < until) {
            await delay(50);
            audit = readAudit();
        }
        assert.notEqual(audit.id, previous, 'No new preview request after save');
        assert.equal(audit.assetPath, 'Assets/Preview.shader');
        assert.deepEqual(centerPixel(audit.preview), rgba);
        return audit.id;
    }

    async function replace(uri, oldText, newText) {
        const editor = await vscode.window.showTextDocument(uri);
        const start = editor.document.getText().indexOf(oldText);
        assert.ok(start >= 0, oldText);
        assert.ok(await editor.edit(edit => edit.replace(new vscode.Range(editor.document.positionAt(start),
            editor.document.positionAt(start + oldText.length)), newText)));
        return editor.document;
    }

    await vscode.window.showTextDocument(shader);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.workspace.getConfiguration('unityShaderAda', shader).update('livePreview.autoRefresh', true, vscode.ConfigurationTarget.Global);
    const initial = await vscode.commands.executeCommand(render, {uri: shader, passIndex: 0});
    assert.deepEqual(centerPixel(initial.preview), [0,0,255,255]);
    let previous = readAudit().id;

    const included = await replace(include, 'float4(0, 0, 1, 1)', 'float4(0, 1, 0, 1)');
    await delay(650);
    assert.equal(readAudit().id, previous, 'Unsaved include must not render');
    assert.ok(await included.save());
    previous = await waitForRender(previous, [0,255,0,255]);

    const other = await replace(unrelated, 'Cull Off', 'Cull Front');
    assert.ok(await other.save());
    await delay(700);
    assert.equal(readAudit().id, previous, 'An unrelated shader must not render');

    const changed = await replace(shader, 'return SavedPreviewColor();', 'return float4(1, 0, 1, 1);');
    assert.ok(await changed.save());
    previous = await waitForRender(previous, [255,0,255,255]);

    assert.equal(previewTabs().length, 1);
    const tabClosed = new Promise(resolve => {
        const watcher = vscode.window.tabGroups.onDidChangeTabs(() => {
            if (!previewTabs().length) { watcher.dispose(); resolve(); }
        });
    });
    assert.ok(await vscode.window.tabGroups.close(previewTabs()));
    await tabClosed;
    const closed = await replace(shader, 'return float4(1, 0, 1, 1);', 'return float4(1, 1, 0, 1);');
    assert.ok(await closed.save());
    await delay(700);
    assert.equal(readAudit().id, previous, 'A closed preview must not render');
    assert.deepEqual(previewTabs(), []);
    console.log('ADA_CHECK Unity automatically rendered green after an include save and magenta after the shader save; ignored unsaved, unrelated and closed-preview changes.');
};
