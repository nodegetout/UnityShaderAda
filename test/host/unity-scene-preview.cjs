const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const assetPath = 'Assets/PreviewScene.unity';
    const uri = vscode.Uri.joinPath(root, ...assetPath.split('/'));
    const redId = process.env.ADA_UNITY_SCENE_RED_CAMERA_ID;
    const blueId = process.env.ADA_UNITY_SCENE_BLUE_CAMERA_ID;
    assert.ok(redId && blueId && redId !== blueId, 'Expected two camera IDs from the native scene runner');

    const original = readFileSync(uri.fsPath);
    const sourceSha256 = createHash('sha256').update(original).digest('hex');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const render = cameraId => vscode.commands.executeCommand('unityShaderAda.previewUnitySceneCamera', {uri, cameraId});

    function check(result, cameraId, expected) {
        assert.ok(result?.preview, JSON.stringify(result));
        assert.equal(result.ok, true);
        assert.equal(result.assetPath, assetPath);
        assert.equal(result.sourceSha256, sourceSha256);
        assert.equal(result.cameraId, cameraId);
        assert.deepEqual(centerPixel(result.preview), expected);
        return result.preview.pngBase64;
    }
    const red = [255, 0, 0, 255];
    const blue = [0, 0, 255, 255];
    const first = check(await render(redId), redId, red);
    const second = check(await render(blueId), blueId, blue);
    assert.notEqual(first, second, 'Both scene cameras produced the same image');
    assert.equal(check(await render(redId), redId, red), first, 'The same scene and camera should reproduce the image');

    assert.equal(await render('nonexistent-camera'), undefined, 'Malformed IDs are refused before replay');
    const missing = await render('999999:999999');
    assert.equal(missing?.ok, false, 'A well-formed but missing camera must fail in Unity');
    assert.equal(missing.preview, undefined);
    assert.deepEqual(readFileSync(uri.fsPath), original);
    console.log('ADA_CHECK Unity rendered both saved scene cameras, repeated an image and rejected an unknown camera without changing the scene');
};
