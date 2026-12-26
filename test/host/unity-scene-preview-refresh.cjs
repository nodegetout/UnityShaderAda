const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const assetPath = 'Assets/PreviewScene.unity';
    const uri = vscode.Uri.joinPath(root, 'Assets', 'PreviewScene.unity');
    const auditUri = vscode.Uri.joinPath(root, 'Temp', 'UnityShaderAda', 'v1', 'scene-preview-audit.json');
    const cameraId = process.env.ADA_UNITY_SCENE_RED_CAMERA_ID;
    assert.ok(cameraId, 'Expected the enumerated red camera ID from the Unity runner');

    const original = Buffer.from(await vscode.workspace.fs.readFile(uri));
    const yaml = original.toString('utf8');
    const position = /^([ \t]*m_LocalPosition:[ \t]*\{x:[ \t]*)-3(,[ \t]*y:[ \t]*0,[ \t]*z:[ \t]*-5\})/gm;
    assert.equal([...yaml.matchAll(position)].length, 1, 'Expected exactly one red camera transform at x=-3, y=0, z=-5');
    const moved = Buffer.from(yaml.replace(position, (_match, prefix, suffix) => prefix + '3' + suffix));
    const originalHash = sha256(original);
    const movedHash = sha256(moved);
    assert.notEqual(movedHash, originalHash);
    const red = [255, 0, 0, 255];
    const blue = [0, 0, 255, 255];

    async function waitForPreview(previousId, hash, expected) {
        const deadline = Date.now() + 15000;
        let audit;
        while (Date.now() < deadline) {
            audit = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(auditUri)).toString('utf8'));
            if (audit.id !== previousId && audit.sourceSha256 === hash) break;
            await delay(75);
        }
        assert.ok(audit?.id && audit.id !== previousId, 'No new scene render after the external write');
        assert.equal(audit.ok, true);
        assert.equal(audit.assetPath, assetPath);
        assert.equal(audit.sourceSha256, hash);
        assert.equal(audit.cameraId, cameraId);
        assert.deepEqual(centerPixel(audit.preview), expected);
        return audit.id;
    }

    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.workspace.getConfiguration('unityShaderAda', uri).update(
        'livePreview.autoRefresh', true, vscode.ConfigurationTarget.Workspace);
    const initial = await vscode.commands.executeCommand('unityShaderAda.previewUnitySceneCamera', {uri, cameraId});
    assert.ok(initial?.preview, JSON.stringify(initial));
    assert.equal(initial.sourceSha256, originalHash);
    assert.equal(initial.cameraId, cameraId);
    assert.deepEqual(centerPixel(initial.preview), red);
    const first = await waitForPreview(undefined, originalHash, red);

    try {
        await vscode.workspace.fs.writeFile(uri, moved);
        const second = await waitForPreview(first, movedHash, blue);

        await vscode.workspace.fs.writeFile(uri, original);
        await waitForPreview(second, originalHash, red);
    } finally {
        if (!Buffer.from(await vscode.workspace.fs.readFile(uri)).equals(original)) {
            await vscode.workspace.fs.writeFile(uri, original);
        }
    }
    assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(uri)), original);
    console.log('ADA_CHECK external scene saves automatically refreshed one saved camera from red to blue and back to red');
};
