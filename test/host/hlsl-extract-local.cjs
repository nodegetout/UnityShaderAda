const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vscode = require('vscode');

const kind = 'refactor.extract.variable';
const title = name => "Extract to local '" + name + "'";

function selection(doc, expression, anchor = expression) {
    const offset = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(expression);
    assert.ok(offset >= 0 && inner >= 0, anchor);
    const start = offset + inner;
    return new vscode.Range(doc.positionAt(start), doc.positionAt(start + expression.length));
}

async function actions(doc, expression, anchor) {
    const range = selection(doc, expression, anchor);
    return (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', doc.uri, range, kind)) ?? [];
}

async function apply(action) {
    assert.ok(action?.edit, 'Expected a source edit');
    assert.equal(action.kind?.value, kind);
    assert.ok(await vscode.workspace.applyEdit(action.edit));
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [include, shader, compute, controls, embedded, computeLocal] = await Promise.all([
        'ExtractLocal.hlsl', 'ExtractLocal.shader', 'ExtractLocal.compute',
        'ExtractControls.hlsl', 'EmbeddedExtract.shader', 'ComputeExtract.compute',
    ].map(open));
    const shaderBytes = readFileSync(shader.uri.fsPath);
    const computeBytes = readFileSync(compute.uri.fsPath);

    await vscode.window.showTextDocument(include);
    const operation = 'inputValue + 0.25f';
    const first = '    float first = ' + operation + ';';
    const second = '    float second = ' + operation + ';';
    const original = include.getText();
    const available = await actions(include, operation, first);
    assert.ok(available.find(action => action.title === title('extractedValue'))?.edit, 'Missing single extraction');
    const batch = available.find(action => action.title === "Extract 2 matching expressions to 'extractedValue'");
    await apply(batch);
    const batchExpected = original
        .replace(first, '    const float extractedValue = ' + operation + ';\n    float first = extractedValue;')
        .replace(second, '    float second = extractedValue;');
    assert.equal(include.getText(), batchExpected);

    const cast = '(uint)(1.75f)';
    const castAction = (await actions(include, cast, 'Choose((uint)(1.75f))'))
        .find(action => action.title === title('extractedValue2'));
    await apply(castAction);
    const castExpected = batchExpected.replace('    return first + second + Choose((uint)(1.75f));',
        '    const uint extractedValue2 = (uint)(1.75f);\n    return first + second + Choose(extractedValue2);');
    assert.equal(include.getText(), castExpected);
    assert.ok(await include.save());
    assert.equal(readFileSync(include.uri.fsPath, 'utf8'), castExpected);

    await vscode.window.showTextDocument(controls);
    for (const [expression, anchor] of [
        ['input +', 'float ordinary = input + 0.25;'],
        ['input * 2.0', 'input > 0 ? input * 2.0 : 0.0'],
        ['input + 0.5', '&& (input + 0.5) > 1.0'],
        ['target.xy', 'WriteOutput(target.xy)'],
        ['target.yx', 'target.yx = float2(1, 0)'],
        ['0.5f + 0.5f', 'ChangeInput(input) + (0.5f + 0.5f)'],
        ['input + 2.0f', 'return input + 2.0f;'],
    ]) {
        const results = await actions(controls, expression, anchor);
        assert.ok(!results.some(item => item.kind?.value === kind && item.edit), 'Unsafe extraction: ' + anchor);
    }

    for (const [expression, anchor] of [
        ['input + 3.0f', 'return input + 3.0f;'],
        ['input * 2', 'return input * 2;'],
    ]) {
        const available = await actions(controls, expression, anchor);
        const positive = available.find(action => action.title === title('extractedValue'));
        assert.ok(positive?.edit, 'Expected a typed extraction: ' + expression);
        const edits = positive.edit.entries().flatMap(([, changes]) => changes);
        assert.ok(edits.some(edit => edit.newText.includes('const float extractedValue = ' + expression + ';')));
    }

    await vscode.window.showTextDocument(embedded);
    const embeddedOriginal = embedded.getText();
    const embeddedAction = (await actions(embedded, '0.25f + 0.125f'))
        .find(action => action.title === title('extractedValue2'));
    await apply(embeddedAction);
    assert.equal(embedded.getText(), embeddedOriginal.replace('            float shade = (0.25f + 0.125f);',
        '            const float extractedValue2 = 0.25f + 0.125f;\n            float shade = (extractedValue2);'));

    await vscode.window.showTextDocument(computeLocal);
    const computeOriginal = computeLocal.getText();
    const computeAction = (await actions(computeLocal, '1u + 2u')).find(action => action.title === title('extractedValue'));
    await apply(computeAction);
    assert.equal(computeLocal.getText(), computeOriginal.replace('    Output[id.x] = 1u + 2u;',
        '    const uint extractedValue = 1u + 2u;\n    Output[id.x] = extractedValue;'));

    assert.deepEqual(readFileSync(shader.uri.fsPath), shaderBytes);
    assert.deepEqual(readFileSync(compute.uri.fsPath), computeBytes);
    console.log('ADA_CHECK exact HLSL selections, batch and type-preserving extracts, safety refusals and saved native fixture');
};
