const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'PreviewMesh.shader');
    const assetPath = 'Assets/Shapes.asset';
    const importedPath = 'Assets/Single.obj';
    const materialAssetPath = 'Assets/Cyan.mat';
    const read = path => readFileSync(vscode.Uri.joinPath(root, ...path.split('/')).fsPath);
    const expectedMainId = process.env.ADA_UNITY_MESH_MAIN_LOCAL_ID;
    const extraId = process.env.ADA_UNITY_MESH_EXTRA_LOCAL_ID;
    assert.match(expectedMainId ?? '', /^-?\d+$/);
    assert.match(extraId ?? '', /^-?\d+$/);
    assert.notEqual(expectedMainId, extraId);
    const originalMesh = read(assetPath);
    const originalImported = read(importedPath);
    const originalMaterial = read(materialAssetPath);
    const originalShader = read('Assets/PreviewMesh.shader');
    const red = [255, 0, 0, 255];
    const cyan = [0, 255, 255, 255];
    const camera = {azimuth: 0, elevation: 0, fieldOfView: 35};
    const changedCamera = {azimuth: 18, elevation: 10, fieldOfView: 55};

    await vscode.window.showTextDocument(uri);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const command = (name, options) => vscode.commands.executeCommand('unityShaderAda.' + name, options);
    const preview = options => command('previewShaderMesh', {uri, ...options});
    const adjust = next => command('adjustUnityMeshPreviewCamera', next);

    function successful(result, rgba) {
        assert.ok(result?.preview, JSON.stringify(result));
        assert.equal(result.compiled, true);
        assert.deepEqual(centerPixel(result.preview), rgba);
        return result;
    }
    function checkMesh(result, index, localId) {
        assert.equal(result.mesh.assetPath, assetPath);
        assert.equal(result.mesh.sha256, sha256(originalMesh));
        assert.equal(result.mesh.subMeshIndex, index);
        assert.match(String(result.mesh.localId), /^-?\d+$/);
        if (localId !== undefined) assert.equal(String(result.mesh.localId), String(localId));
    }
    function checkMaterial(result) {
        assert.equal(result.materialAssetPath, materialAssetPath);
        assert.equal(result.materialSha256, sha256(originalMaterial));
    }

    const builtin = successful(await preview({mesh: {primitive: 'cube', subMeshIndex: 0}}), red);
    assert.equal(builtin.mesh.primitive, 'cube');
    assert.equal(builtin.mesh.subMeshIndex, 0);

    const imported = successful(await preview({mesh: {assetPath: importedPath, subMeshIndex: 0}, camera}), red);
    assert.equal(imported.mesh.assetPath, importedPath);
    assert.equal(imported.mesh.sha256, sha256(originalImported));
    assert.equal(imported.mesh.subMeshIndex, 0);
    assert.match(String(imported.mesh.localId), /^-?[1-9]\d*$/);

    const extra = successful(await preview({
        mesh: {assetPath, localId: extraId, subMeshIndex: 0}, camera
    }), red);
    checkMesh(extra, 0, extraId);

    const first = successful(await preview({mesh: {assetPath, subMeshIndex: 0}, camera}), red);
    checkMesh(first, 0, expectedMainId);
    assert.deepEqual(first.camera, camera);
    const mainId = first.mesh.localId;

    const second = successful(await preview({
        mesh: {assetPath, localId: mainId, subMeshIndex: 1}, materialAssetPath, camera
    }), cyan);
    checkMesh(second, 1, mainId);
    checkMaterial(second);
    const sameMaterialFirst = successful(await preview({
        mesh: {assetPath, localId: mainId, subMeshIndex: 0}, materialAssetPath, camera
    }), cyan);
    checkMesh(sameMaterialFirst, 0, mainId);
    checkMaterial(sameMaterialFirst);
    assert.notEqual(sameMaterialFirst.preview.pngBase64, second.preview.pngBase64, 'submeshes should have distinct silhouettes');

    const adjusted = successful(await adjust(changedCamera), cyan);
    checkMesh(adjusted, 0, mainId);
    checkMaterial(adjusted);
    assert.deepEqual(adjusted.camera, changedCamera);
    assert.notEqual(adjusted.preview.pngBase64, sameMaterialFirst.preview.pngBase64, 'camera must change the rendered geometry');

    assert.equal(await adjust({...camera, fieldOfView: 400}), undefined);
    const badSubMesh = await preview({mesh: {assetPath, localId: mainId, subMeshIndex: 2}, camera});
    assert.equal(badSubMesh?.ok, false, JSON.stringify(badSubMesh));
    assert.equal(badSubMesh.preview, undefined);

    const known = [read(assetPath), read(importedPath), read(materialAssetPath), read('Assets/PreviewMesh.shader')];
    assert.deepEqual(known, [originalMesh, originalImported, originalMaterial, originalShader]);
    console.log('ADA_CHECK Unity mesh preview rendered a primitive, a saved mesh with two submeshes and a second subasset, camera changes, and a persisted material');
};
