const assert = require('node:assert/strict');
const {readFileSync, readdirSync, realpathSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');
const vscode = require('vscode');

function snapshot(directory) {
    const result = new Map();
    for (const entry of readdirSync(directory, {withFileTypes: true})) {
        const path = join(directory, entry.name);
        result.set(entry.name, entry.isDirectory() ? snapshot(path) : readFileSync(path));
    }
    return result;
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const before = snapshot(root.fsPath);
    const existing = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', 'Existing.shader'));
    const version = existing.version;
    await vscode.window.showTextDocument(existing);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const cases = [
        {
            kind: 'builtin-image-effect',
            name: 'Hidden/UnityShaderAda/TemplateBuiltinImageEffect',
            file: 'BuiltinImageEffect.shader',
            pass: 'ImageEffect',
            texture: '_MainTex',
        },
        {
            kind: 'urp-fullscreen',
            name: 'Hidden/UnityShaderAda/TemplateUrpFullscreen',
            file: 'UrpFullscreen.shader',
            pass: 'Fullscreen',
            texture: '_BlitTexture',
        },
    ];
    const generated = [];
    for (const {kind, name, file, pass, texture} of cases) {
        const uri = await vscode.commands.executeCommand('unityShaderAda.newShader', {kind, name});
        assert.ok(uri, kind);
        const doc = await vscode.workspace.openTextDocument(uri);
        assert.equal(doc.uri.scheme, 'untitled', kind);
        assert.equal(doc.languageId, 'shaderlab', kind);
        const source = doc.getText();
        assert.ok(source.includes('Shader "' + name + '"'), kind);
        assert.ok(source.includes('Name "' + pass + '"'), kind);
        assert.match(source, /\b_EffectStrength\s*\([^\r\n]*\)\s*=\s*0(?:\.0+)?[ \t]*(?:\/\/[^\r\n]*)?$/m);
        assert.match(source, new RegExp('\\b' + texture + '\\b'));
        assert.match(source, /#pragma[ \t]+vertex[ \t]+\w+/);
        assert.match(source, /#pragma[ \t]+fragment[ \t]+\w+/);
        if (kind === 'builtin-image-effect') {
            assert.match(source, /\b(?:CGPROGRAM|HLSLPROGRAM)\b/);
            assert.doesNotMatch(source, /render-pipelines\.universal/);
        } else {
            assert.match(source, /\bHLSLPROGRAM\b/);
            assert.match(source, /#include\s+"Packages\/com\.unity\.render-pipelines\.core\/Runtime\/Utilities\/Blit\.hlsl"/);
        }
        generated.push([file, source]);
    }

    assert.equal(existing.version, version);
    assert.equal(existing.isDirty, false);
    assert.deepEqual(snapshot(root.fsPath), before);
    const output = process.env.ADA_IMAGE_EFFECT_OUTPUT && realpathSync(process.env.ADA_IMAGE_EFFECT_OUTPUT);
    if (output) {
        assert.deepEqual(readdirSync(output), [], 'Expected an existing empty template output directory');
        for (const [name, text] of generated) writeFileSync(join(output, name), text, {flag: 'wx'});
        console.log('Generated image effect shaders exported to ' + output);
    }
    console.log('ADA_CHECK Built-In Image Effect and URP Fullscreen templates opened as untitled ShaderLab without changing project files');
};
