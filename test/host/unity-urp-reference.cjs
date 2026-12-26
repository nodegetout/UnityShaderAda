const assert = require('node:assert/strict');
const vscode = require('vscode');

const manual = 'https://docs.unity3d.com/6000.0/Documentation/Manual/';

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const open = async name => {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name + '.shader'));
        await vscode.window.showTextDocument(doc);
        return doc;
    };
    const hover = async (doc, token) => {
        const offset = doc.getText().lastIndexOf(token);
        assert.ok(offset >= 0, token);
        const hits = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, doc.positionAt(offset + 1));
        return (hits ?? []).map(hit => ({
            range: hit.range,
            text: hit.contents.map(item => typeof item === 'string' ? item : item.value).join('\n'),
        }));
    };
    const documentation = async (doc, token, page) => {
        const hits = await hover(doc, token);
        const reference = hits.find(hit => hit.text.includes(manual + page));
        assert.ok(reference, `Expected official ${page} documentation for ${token}. Got: ${JSON.stringify(hits)}`);
        assert.ok(reference.range, `Missing hover range for ${token}`);
        assert.equal(doc.getText(reference.range), token);
    };

    const builtin = await open('Builtin');
    await documentation(builtin, '_Time', 'SL-UnityShaderVariables.html');
    await documentation(builtin, 'UnityObjectToClipPos', 'SL-BuiltinFunctions.html');
    assert.ok(!(await hover(builtin, 'GetMainLight')).some(hit => hit.text.includes(manual + 'urp/')));

    const universal = await open('Universal');
    await documentation(universal, 'GetMainLight', 'urp/use-built-in-shader-methods-lighting.html');
    await documentation(universal, 'TransformObjectToHClip', 'urp/use-built-in-shader-methods-transformations.html');

    const unrelated = await open('Unrelated');
    for (const token of ['GetMainLight', 'TransformObjectToHClip']) {
        assert.ok(!(await hover(unrelated, token)).some(hit => hit.text.includes(manual + 'urp/')), token);
    }

    const shadow = await open('Shadow');
    const local = await hover(shadow, 'GetMainLight');
    assert.match(local.map(hit => hit.text).join('\n'), /GetMainLight\(float localStrength\)/);
    assert.ok(!local.some(hit => hit.text.includes(manual + 'urp/')));
    console.log('PASS: Built-in and URP Unity documentation hovers, exact token ranges, pipeline gating, and local symbol precedence.');
};
