const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const kind = 'refactor.rewrite.signature';
const title = "Configure arguments for 'newParameter'";
const oldSignature = 'float BlendEnergy(float value)';
const signature = 'float BlendEnergy(float value, float newParameter)';
const selectedCall = 'float first = BlendEnergy(float(0.25f));';
const selectedWithExtra = 'float first = BlendEnergy(float(0.25f), float(0.125f));';

function startOf(doc, anchor, token) {
    const offset = doc.getText().indexOf(anchor);
    const inner = anchor.indexOf(token);
    assert.ok(offset >= 0 && inner >= 0, anchor);
    return doc.positionAt(offset + inner);
}

function override(doc, anchor, expression) {
    const {line, character} = startOf(doc, anchor, 'BlendEnergy');
    return {uri: doc.uri.toString(), line, character, expression};
}

async function action(doc) {
    const position = startOf(doc, selectedWithExtra, 'float(0.125f)').translate(0, 1);
    const range = new vscode.Range(position, position);
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            const choices = (await vscode.commands.executeCommand(
                'vscode.executeCodeActionProvider', doc.uri, range, kind)) ?? [];
            const found = choices.find(candidate => candidate.title === title);
            assert.ok(found?.command, title);
            assert.equal(found.kind?.value, kind);
            return found.command;
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline) {
                throw new Error('Configure Arguments action canceled at ' + doc.fileName + ' [' + selectedWithExtra + ']', {cause: error});
            }
            await delay(125 * attempt);
        }
    }
}

function execute(command, values) {
    return vscode.commands.executeCommand(command.command, ...(command.arguments ?? []), {values});
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const [shader, compute, prototype, definition] = await Promise.all([
        'ConfigureArguments.shader', 'ConfigureArguments.compute', 'ParameterPrototype.hlsl', 'ParameterDefinition.hlsl',
    ].map(open));
    const docs = [shader, compute, prototype, definition];
    const original = docs.map(doc => doc.getText());
    const editor = await vscode.window.showTextDocument(shader);
    const insert = startOf(shader, selectedCall, '0.25f').translate(0, '0.25f)'.length);
    assert.ok(await editor.edit(edit => edit.insert(insert, ', float(0.125f)')));
    const prepared = original[0].replace(selectedCall, selectedWithExtra);
    assert.equal(shader.getText(), prepared);

    const values = [
        override(shader, 'float second = BlendEnergy(float(0.375f));', 'shaderGain'),
        override(shader, 'float tail = BlendEnergy(float(0.375f));', 'shaderGain * 2.0f'),
        override(compute, 'float first = BlendEnergy(float(0.75f));', 'computeGain + 0.25f'),
        override(compute, 'float second = BlendEnergy(float(0.25f));', 'float(0.5f)'),
    ];
    const requested = await action(shader);
    const stable = docs.map(doc => [doc.version, doc.getText()]);
    for (const invalid of ['computeGain++', 'float2(1, 2)']) {
        const bad = values.map((value, index) => index === 2 ? {...value, expression: invalid} : value);
        assert.equal(await execute(requested, bad), false, invalid);
        assert.deepEqual(docs.map(doc => [doc.version, doc.getText()]), stable,
            'Invalid overrides must leave every document untouched');
    }

    const end = shader.positionAt(shader.getText().length);
    assert.ok(await editor.edit(edit => edit.insert(end, '\n')));
    const stale = docs.map(doc => [doc.version, doc.getText()]);
    assert.equal(await execute(requested, values), false, 'A previous action cannot edit a newer document');
    assert.deepEqual(docs.map(doc => [doc.version, doc.getText()]), stale);
    assert.ok(await editor.edit(edit => edit.delete(new vscode.Range(end, shader.positionAt(shader.getText().length)))));
    assert.equal(shader.getText(), prepared);

    assert.equal(await execute(await action(shader), values), true);
    const expected = [
        prepared.replace('float second = BlendEnergy(float(0.375f));', 'float second = BlendEnergy(float(0.375f), shaderGain);')
            .replace('float tail = BlendEnergy(float(0.375f));', 'float tail = BlendEnergy(float(0.375f), shaderGain * 2.0f);'),
        original[1].replace('float first = BlendEnergy(float(0.75f));', 'float first = BlendEnergy(float(0.75f), computeGain + 0.25f);')
            .replace('float second = BlendEnergy(float(0.25f));', 'float second = BlendEnergy(float(0.25f), float(0.5f));'),
        original[2].replace(oldSignature, signature),
        original[3].replace(oldSignature, signature),
    ];
    for (const [index, doc] of docs.entries()) {
        assert.notEqual(expected[index], original[index], doc.fileName);
        assert.equal(doc.getText(), expected[index], doc.fileName);
        assert.ok(await doc.save());
        assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), expected[index]);
    }

    console.log('ADA_CHECK HLSL configured distinct arguments by URI and position, rejected invalid and stale changes atomically, and saved all four files');
};
