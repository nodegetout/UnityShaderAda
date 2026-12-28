const assert = require('node:assert/strict');
const {copyFileSync, mkdirSync, readFileSync} = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async () => {
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, 'Assets', 'RenderState.shader');
    const editor = await vscode.window.showTextDocument(uri);
    const doc = editor.document;
    const original = readFileSync(uri.fsPath, 'utf8');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const position = (anchor, word) => {
        const start = doc.getText().indexOf(anchor);
        assert.ok(start >= 0, anchor);
        return doc.positionAt(start + anchor.indexOf(word) + 1);
    };
    async function hover(anchor, word, page) {
        const entries = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, position(anchor, word));
        const info = entries.find(entry => entry.contents.some(content => content.value.includes('/SL-' + page + '.html')));
        assert.ok(info, `Missing ${page} quick documentation for ${word}`);
        assert.equal(doc.getText(info.range), word);
        return info.contents.map(content => content.value).join('\n');
    }
    assert.match(await hover('Shader "', 'Shader', 'Shader'), /Unity 6000\.7\.1f1/);
    assert.match(await hover('Blend One Zero', 'Blend', 'Blend'), /Blend <src> <dst>/);
    assert.match(await hover('Pass Keep', 'Pass', 'Stencil'), /stencil and depth/);
    assert.match(await hover('"Blend", Color', 'Color', 'Properties'), /RGBA/);
    assert.match(await hover('Name "PREVIEW"', 'Name', 'Name'), /UsePass/);
    assert.match(await hover('LOD 100', 'LOD', 'ShaderLOD'), /detail level/);
    assert.match(await hover('AlphaToMask On', 'AlphaToMask', 'AlphaToMask'), /sample coverage/);
    assert.match(await hover('CompFront Always', 'CompFront', 'Stencil'), /front-facing/);
    assert.match(await hover('PassBack Keep', 'PassBack', 'Stencil'), /back-facing/);

    const outline = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
    const shader = outline.find(symbol => symbol.name.startsWith('Shader Hidden/UnityShaderAda/'));
    const subshader = shader?.children.find(symbol => symbol.name === 'SubShader');
    const pass = subshader?.children.find(symbol => symbol.name === 'Pass PREVIEW');
    function verifyState(owner, name, line, operand) {
        const symbol = owner?.children.find(item => item.name === name);
        assert.ok(symbol, 'Missing render-state symbol ' + name);
        assert.equal(doc.getText(symbol.range), line);
        assert.equal(doc.getText(symbol.selectionRange), name);
        assert.ok(symbol.range.contains(position(line, operand)), name);
    }
    verifyState(subshader, 'Cull', 'Cull Off', 'Off');
    verifyState(subshader, 'ZWrite', 'ZWrite Off', 'Off');
    verifyState(pass, 'Blend', 'Blend One Zero', 'One');
    verifyState(pass, 'AlphaToMask', 'AlphaToMask On', 'On');
    const stencil = pass.children.find(symbol => symbol.name === 'Stencil');
    verifyState(stencil, 'CompFront', 'CompFront Always', 'Always');
    verifyState(stencil, 'PassBack', 'PassBack Keep', 'Keep');

    const complete = async (anchor, word, wanted) => {
        const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, position(anchor, word));
        const match = result.items.find(item => item.label === wanted);
        assert.ok(match, wanted);
        assert.ok(match.range instanceof vscode.Range, wanted);
        assert.equal(doc.getText(match.range), word);
        return match;
    };
    await complete('BlendOp Add', 'Add', 'RevSub');
    await complete('Pass Keep', 'Keep', 'Replace');
    await complete('CompFront Always', 'Always', 'LEqual');
    await complete('PassBack Keep', 'Keep', 'Invert');
    const blend = await complete('Blend One Zero', 'One', 'SrcAlpha');
    const alphaToMask = await complete('AlphaToMask On', 'On', 'Off');
    assert.ok(await editor.edit(edit => {
        edit.replace(blend.range, blend.insertText ?? blend.label);
        edit.replace(alphaToMask.range, alphaToMask.insertText ?? alphaToMask.label);
    }));
    assert.match(doc.getText(), /Blend SrcAlpha Zero \/\/ keep destination/);
    assert.match(doc.getText(), /AlphaToMask Off \/\/ keep alpha setting/);
    assert.equal(readFileSync(uri.fsPath, 'utf8'), original);
    const output = process.env.ADA_SHADERLAB_INSIGHT_RESULT;
    if (output) {
        assert.ok(await doc.save());
        mkdirSync(path.dirname(output), {recursive:true});
        copyFileSync(uri.fsPath, output);
    }
    console.log('ADA_CHECK ShaderLab quick documentation, render-state document symbols and exact completion edits.');
};
