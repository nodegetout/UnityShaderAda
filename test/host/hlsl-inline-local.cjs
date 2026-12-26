const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');

const kind = 'refactor.inline';
const title = name => "Inline local '" + name + "'";

function identifier(doc, name, anchor) {
    const start = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(name);
    assert.ok(start >= 0 && inner >= 0, anchor);
    const position = doc.positionAt(start + inner + 1);
    return new vscode.Range(position, position);
}

async function action(doc, name, anchor) {
    const range = identifier(doc, name, anchor);
    const results = await vscode.commands.executeCommand('vscode.executeCodeActionProvider', doc.uri, range, kind);
    return results?.find(item => item.title === title(name));
}

function checkEdit(edit, doc, name, declaration, replacements, replacementText) {
    assert.ok(edit, 'Expected an inline edit for ' + name);
    const entries = edit.entries();
    assert.equal(entries.length, 1, 'Only the declaration document should be edited');
    assert.equal(entries[0][0].fsPath, doc.uri.fsPath);
    const edits = entries[0][1];
    assert.equal(edits.length, replacements + 1);
    assert.equal(edits.filter(item => item.newText === '' &&
        doc.getText(item.range).includes(declaration)).length, 1);
    const uses = edits.filter(item => item.newText !== '');
    assert.equal(uses.length, replacements);
    assert.ok(uses.every(item => item.newText === replacementText && doc.getText(item.range) === name));
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [include, shader, compute, controls, embedded, computeLocal] = await Promise.all([
        'InlineLocal.hlsl', 'InlineLocal.shader', 'InlineLocal.compute',
        'InlineControls.hlsl', 'EmbeddedInline.shader', 'ComputeInline.compute',
    ].map(open));
    const shaderBytes = readFileSync(shader.uri.fsPath);
    const computeBytes = readFileSync(compute.uri.fsPath);

    await vscode.window.showTextDocument(include);
    const gainLine = '    const float gain = (inputValue + 0.25) * (2.0 - 1.0);\n';
    const gainRead = 'return gain + gain + Choose(lane) + control * stored;';
    const gainText = '((float)((inputValue + 0.25) * (2.0 - 1.0)))';
    const original = include.getText();
    const declarationAction = await action(include, 'gain', gainLine);
    const referenceAction = await action(include, 'gain', gainRead);
    assert.equal(declarationAction?.kind?.value, kind);
    assert.equal(referenceAction?.kind?.value, kind);
    checkEdit(declarationAction.edit, include, 'gain', gainLine.trim(), 2, gainText);
    checkEdit(referenceAction.edit, include, 'gain', gainLine.trim(), 2, gainText);
    assert.ok(await vscode.workspace.applyEdit(referenceAction.edit));
    const afterGain = original.replace(gainLine, '').replace('return gain + gain +', 'return ' + gainText + ' + ' + gainText + ' +');
    assert.equal(include.getText(), afterGain);

    const laneLine = '    uint lane = 1.75;\n';
    const laneText = '((uint)(1.75))';
    const laneAction = await action(include, 'lane', 'Choose(lane)');
    checkEdit(laneAction?.edit, include, 'lane', laneLine.trim(), 1, laneText);
    assert.ok(await vscode.workspace.applyEdit(laneAction.edit));
    const final = afterGain.replace(laneLine, '').replace('Choose(lane)', 'Choose(' + laneText + ')');
    assert.equal(include.getText(), final);
    assert.ok(await include.save());
    assert.equal(readFileSync(include.uri.fsPath, 'utf8'), final);

    await vscode.window.showTextDocument(controls);
    for (const [name, anchor] of [
        ['assigned', 'float assigned = 0.125;'],
        ['outputValue', 'float outputValue = 0.125;'],
        ['sideEffect', 'float sideEffect = ChangeValue(input);'],
        ['captured', 'float captured = dependency + 1.0;'],
        ['macroValue', 'float macroValue = INLINE_LITERAL;'],
    ]) {
        assert.equal(await action(controls, name, anchor), undefined, 'Unsafe initializer or binding: ' + name);
    }

    const shadowAction = await action(controls, 'repeat', 'float first = repeat;');
    checkEdit(shadowAction?.edit, controls, 'repeat', 'float repeat = 0.25;', 2, '((float)(0.25))');
    const beforeShadow = controls.getText();
    assert.ok(await vscode.workspace.applyEdit(shadowAction.edit));
    assert.equal(controls.getText(), beforeShadow
        .replace('    float repeat = 0.25;\n', '')
        .replace('first = repeat;', 'first = ((float)(0.25));')
        .replace('return first + repeat;', 'return first + ((float)(0.25));'));

    for (const [doc, name, use, declaration, replacement] of [
        [embedded, 'shade', 'return float4(shade, 0, 0, 1);', 'float shade = 0.25;', '((float)(0.25))'],
        [computeLocal, 'index', 'Output[id.x] = index;', 'uint index = 1;', '((uint)(1))'],
    ]) {
        await vscode.window.showTextDocument(doc);
        checkEdit((await action(doc, name, use))?.edit, doc, name, declaration, 1, replacement);
    }

    assert.deepEqual(readFileSync(shader.uri.fsPath), shaderBytes);
    assert.deepEqual(readFileSync(compute.uri.fsPath), computeBytes);
    console.log('ADA_CHECK type-preserving HLSL inline refactor from declaration and use, binding isolation, safety refusals and saved native fixture');
};
