const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const kind = 'refactor.rewrite.signature';
const requiredTitle = "Add parameter 'newParameter' to signature and calls";
const optionalTitle = "Add optional parameter 'newParameter' with selected default";
const scaleCall = 'ScaleEnergy(float(0.375f))';
const biasCall = 'BiasEnergy(float(0.125f), float(0.25f))';
const scaleExtra = 'float(0.5f)';
const biasExtra = 'float(0.125f)';

async function actions(doc, anchor, selected, fromEnd = false) {
    const offset = doc.getText().indexOf(anchor);
    const inner = fromEnd ? anchor.lastIndexOf(selected) : anchor.indexOf(selected);
    assert.ok(offset >= 0 && inner >= 0, anchor);
    const position = doc.positionAt(offset + inner + 1);
    const range = new vscode.Range(position, position);
    const maxAttempts = 4;
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', doc.uri, range, kind)) ?? [];
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= maxAttempts || Date.now() >= deadline)
                throw new Error('Add Parameter canceled at ' + doc.fileName + ' [' + anchor + ']', {cause: error});
            await delay(125 * attempt);
        }
    }
}

async function addArgument(doc, call, argument) {
    const editor = await vscode.window.showTextDocument(doc);
    const start = doc.getText().indexOf(call);
    assert.ok(start >= 0 && call.endsWith(')'), call);
    assert.ok(await editor.edit(edit => edit.insert(doc.positionAt(start + call.length - 1), ', ' + argument)));
    return call.slice(0, -1) + ', ' + argument + ')';
}

async function applyAction(candidates, title, documents) {
    const action = candidates.find(candidate => candidate.title === title);
    assert.ok(action?.edit, title);
    assert.equal(action.kind.value, kind);
    const actual = action.edit.entries().map(([uri]) => realpathSync(uri.fsPath)).sort();
    const expected = documents.map(doc => realpathSync(doc.uri.fsPath)).sort();
    assert.deepEqual(actual, expected, title);
    let applied;
    try {
        applied = await vscode.workspace.applyEdit(action.edit);
    } catch (error) {
        throw new Error('Unable to apply ' + title, {cause: error});
    }
    assert.ok(applied, title);
}

function expectText(doc, expected) {
    assert.equal(doc.getText(), expected, doc.fileName);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [shader, compute, prototype, definition, controls] = await Promise.all([
        'AddParameter.shader', 'AddParameter.compute', 'ParameterPrototype.hlsl', 'ParameterDefinition.hlsl',
        'AddParameterControls.shader',
    ].map(open));
    const documents = [shader, compute, prototype, definition];
    const original = new Map(documents.map(doc => [doc, doc.getText()]));

    const benchRequired = await addArgument(shader, scaleCall, scaleExtra);
    const shaderRequired = original.get(shader).replace(scaleCall, benchRequired);
    expectText(shader, shaderRequired);
    await applyAction(await actions(shader, benchRequired, scaleExtra), requiredTitle, [compute, prototype, definition]);
    expectText(shader, shaderRequired);
    const computeRequired = original.get(compute).replace(scaleCall, benchRequired);
    expectText(compute, computeRequired);
    const requiredSignature = 'float ScaleEnergy(float value, float newParameter)';
    const protoRequired = original.get(prototype).replace('float ScaleEnergy(float value)', requiredSignature);
    const defRequired = original.get(definition).replace('float ScaleEnergy(float value)', requiredSignature);
    expectText(prototype, protoRequired);
    expectText(definition, defRequired);

    const benchOptional = await addArgument(shader, biasCall, biasExtra);
    const shaderOptional = shaderRequired.replace(biasCall, benchOptional);
    expectText(shader, shaderOptional);
    await applyAction(await actions(shader, benchOptional, biasExtra, true), optionalTitle, [prototype, definition]);
    expectText(shader, shaderOptional);
    expectText(compute, computeRequired);
    const protoOptional = protoRequired.replace('float BiasEnergy(float value, float bias = 0.25f)',
        'float BiasEnergy(float value, float bias = 0.25f, float newParameter = float(0.125f))');
    const defOptional = defRequired.replace('float BiasEnergy(float value, float bias)',
        'float BiasEnergy(float value, float bias, float newParameter)');
    expectText(prototype, protoOptional);
    expectText(definition, defOptional);

    const saved = [shaderOptional, computeRequired, protoOptional, defOptional];
    for (const [index, doc] of documents.entries()) {
        assert.notEqual(saved[index], original.get(doc), doc.fileName);
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), saved[index]);
    }

    await vscode.window.showTextDocument(controls);
    for (const [anchor, selection] of [
        ['Exact(0.125f);', '0.125f'],
        ['Exact(0.25f, 0.375f, 0.5f);', '0.5f'],
        ['Clash(0.125f, 0.25f);', '0.25f'],
    ]) {
        const rejected = await actions(controls, anchor, selection);
        assert.ok(!rejected.some(action => /^Add (?:optional )?parameter /.test(action.title) && action.edit),
            'Unexpected parameter addition at ' + anchor);
    }

    const beforeControl = controls.getText();
    await applyAction(await actions(controls, 'Sample(0.25f, gain)', 'gain'),
        "Add parameter 'gain' (use zero at other calls)", [controls]);
    expectText(controls, beforeControl.replace('float Sample(float value)', 'float Sample(float value, float gain)')
        .replace('Sample(0.5f)', 'Sample(0.5f, (float)0)'));

    console.log('ADA_CHECK required and optional HLSL parameter additions, preserved extra arguments, default omission, overload guards and typed fallback');
};
