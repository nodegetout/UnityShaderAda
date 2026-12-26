const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.joinPath(root, 'Assets', 'PreviewMaterial.shader');
    const plain = 'Assets/Plain.mat';
    const featured = 'Assets/Featured.mat';
    const asset = path => vscode.Uri.joinPath(root, ...path.split('/')).fsPath;
    const originals = new Map([plain, featured, 'Assets/Green.asset'].map(path => [path, readFileSync(asset(path))]));
    const originalShader = readFileSync(uri.fsPath);
    const feature = 'PREVIEW_RED';

    await vscode.window.showTextDocument(uri);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const preview = 'unityShaderAda.previewShaderPass';
    const materialPreview = 'unityShaderAda.previewShaderPassWithMaterial';
    const options = {uri, passIndex: 0};

    function check(result, expected) {
        assert.ok(result?.preview, JSON.stringify(result));
        assert.deepEqual(centerPixel(result.preview), expected);
    }
    function checkMaterial(result, materialAssetPath, keywords, pixel) {
        check(result, pixel);
        assert.deepEqual(result.keywords, keywords);
        assert.equal(result.materialAssetPath, materialAssetPath);
        const expectedSha256 = createHash('sha256').update(originals.get(materialAssetPath)).digest('hex');
        assert.equal(result.materialSha256, expectedSha256);
        for (const [path, contents] of originals) {
            assert.deepEqual(readFileSync(asset(path)), contents, path);
        }
        assert.deepEqual(readFileSync(uri.fsPath), originalShader);
    }

    check(await vscode.commands.executeCommand(preview, options), [255, 255, 255, 255]);
    checkMaterial(await vscode.commands.executeCommand(materialPreview, {...options, materialAssetPath: plain}),
        plain, [], [0, 255, 0, 255]);
    checkMaterial(await vscode.commands.executeCommand(materialPreview, {...options, materialAssetPath: featured}),
        featured, [feature], [255, 0, 0, 255]);
    checkMaterial(await vscode.commands.executeCommand(materialPreview, {...options, materialAssetPath: featured, keywords: []}),
        featured, [], [0, 255, 0, 255]);
    checkMaterial(await vscode.commands.executeCommand(materialPreview, options),
        featured, [feature], [255, 0, 0, 255]);
    check(await vscode.commands.executeCommand(preview, options), [255, 255, 255, 255]);
    assert.equal(vscode.window.activeTextEditor?.document.isDirty, false);
    console.log('ADA_CHECK Unity material preview preserves default rendering, selected asset and source keywords');
};
