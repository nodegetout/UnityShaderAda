const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');
const {centerPixel} = require('../../tests/unity-live-render/pixels.cjs');

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const asset = name => vscode.Uri.joinPath(root, 'Assets', name);
    const shader = asset('PreviewMaterial.shader');
    const plain = asset('Plain.mat');
    const featured = asset('Featured.mat');
    const materialAssetPath = 'Assets/Plain.mat';
    const auditFile = vscode.Uri.joinPath(root, 'Temp', 'UnityShaderAda', 'v1', 'material-preview-audit.json');
    const readAudit = async () => JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(auditFile)).toString('utf8'));
    const original = Buffer.from(await vscode.workspace.fs.readFile(plain));
    const unrelated = Buffer.from(await vscode.workspace.fs.readFile(featured));
    const yaml = original.toString('utf8');
    const greenTint = /^([ \t]*- _Tint:[ \t]*\{[ \t]*r:[^,]+,[ \t]*g:[ \t]*)1(?:\.0+)?(,[ \t]*b:[^}\r\n]+\})[ \t]*$/gm;
    assert.equal([...yaml.matchAll(greenTint)].length, 1, 'Expected exactly one saved _Tint with green set to 1');
    const edited = Buffer.from(yaml.replace(greenTint, (_line, prefix, suffix) => prefix + '0' + suffix));
    assert.notDeepEqual(edited, original);
    const initialHash = sha256(original);
    const editedHash = sha256(edited);

    async function waitForPreview(previousId, hash, expected) {
        const deadline = Date.now() + 15000;
        let audit;
        while (Date.now() < deadline) {
            audit = await readAudit();
            if (audit.id !== previousId && audit.materialSha256 === hash) break;
            await delay(75);
        }
        assert.ok(audit?.id && audit.id !== previousId, 'No new render request after the material write');
        assert.equal(audit.materialSha256, hash);
        assert.equal(audit.assetPath, 'Assets/PreviewMaterial.shader');
        assert.equal(audit.materialAssetPath, materialAssetPath);
        assert.deepEqual(audit.keywords, []);
        assert.deepEqual(centerPixel(audit.preview), expected);
        return audit.id;
    }

    await vscode.window.showTextDocument(shader);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.workspace.getConfiguration('unityShaderAda', shader).update(
        'livePreview.autoRefresh', true, vscode.ConfigurationTarget.Workspace);
    const initial = await vscode.commands.executeCommand('unityShaderAda.previewShaderPassWithMaterial',
        {uri: shader, passIndex: 0, materialAssetPath});
    assert.ok(initial?.preview, 'Initial preview did not render');
    assert.equal(initial.materialSha256, initialHash);
    assert.deepEqual(centerPixel(initial.preview), [0, 255, 0, 255]);
    const before = await waitForPreview(undefined, initialHash, [0, 255, 0, 255]);

    try {
        await vscode.workspace.fs.writeFile(plain, edited);
        const black = await waitForPreview(before, editedHash, [0, 0, 0, 255]);

        await vscode.workspace.fs.writeFile(featured, Buffer.concat([unrelated, Buffer.from('\n')]));
        await delay(900);
        assert.equal((await readAudit()).id, black, 'An unrelated material write must not refresh the preview');
        await vscode.workspace.fs.writeFile(featured, unrelated);

        await vscode.workspace.fs.writeFile(plain, original);
        await waitForPreview(black, initialHash, [0, 255, 0, 255]);
    } finally {
        for (const [uri, bytes] of [[plain, original], [featured, unrelated]]) {
            if (!Buffer.from(await vscode.workspace.fs.readFile(uri)).equals(bytes)) {
                await vscode.workspace.fs.writeFile(uri, bytes);
            }
        }
    }
    assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(plain)), original);
    assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(featured)), unrelated);
    console.log('ADA_CHECK Unity automatically refreshed the selected material to black and green and ignored an unrelated material write');
};
