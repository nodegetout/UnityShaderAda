const assert = require('node:assert/strict');
const {readFileSync, realpathSync, watch} = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

async function until(read, message, timeout = 22000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const result = read();
        if (result) return result;
        await delay(50);
    }
    assert.fail(message);
}

async function replace(editor, original, replacement) {
    const doc = editor.document;
    const offset = doc.getText().indexOf(original);
    assert.ok(offset >= 0, original);
    const range = new vscode.Range(doc.positionAt(offset), doc.positionAt(offset + original.length));
    assert.ok(await editor.edit(edit => edit.replace(range, replacement)));
    assert.ok(doc.isDirty);
}

async function save(doc) {
    assert.ok(await doc.save());
    assert.equal(doc.isDirty, false);
}

function problems(doc) {
    return vscode.languages.getDiagnostics(doc.uri).filter(item => item.source === 'Unity live compiler');
}

async function verifyError(doc, token) {
    const failure = await until(() => problems(doc).find(issue =>
        issue.severity === vscode.DiagnosticSeverity.Error && issue.message.includes(token)),
    'Missing Unity Compute diagnostic for ' + token + ' in ' + doc.uri.fsPath);
    const expectedLine = doc.positionAt(doc.getText().indexOf(token)).line;
    assert.equal(failure.range.start.line, expectedLine);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.window.showTextDocument(vscode.Uri.file(realpathSync(vscode.Uri.joinPath(root, 'Assets', name).fsPath)));
    const single = await open('SaveKernel.compute');
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const configuration = vscode.workspace.getConfiguration('unityShaderAda', single.document.uri);
    const setting = 'compileOnSave';
    const target = vscode.ConfigurationTarget.WorkspaceFolder;
    const previous = configuration.inspect(setting)?.workspaceFolderValue;
    assert.equal(configuration.get(setting), false);
    const queue = path.join(root.fsPath, 'Temp', 'UnityShaderAda', 'v1', 'requests');
    const changes = new Set();
    const payloads = new Map();
    const observer = watch(queue, (_event, name) => {
        if (!name || !/^[a-f0-9]{32}\.json(?:\.tmp)?$/.test(name)) return;
        const id = name.split('.')[0];
        changes.add(id);
        try {
            payloads.set(id, JSON.parse(readFileSync(path.join(queue, name), 'utf8')));
        } catch (error) {
            if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
        }
    });
    const responseFolder = path.join(path.dirname(queue), 'responses');
    const responses = new Map();
    const observeResponses = watch(responseFolder, (_event, name) => {
        if (!name || !/^[a-f0-9]{32}\.json$/.test(name)) return;
        try {
            responses.set(name.split('.')[0], JSON.parse(readFileSync(path.join(responseFolder, name), 'utf8')));
        } catch (error) {
            if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
        }
    });
    async function expectRequest(before, assetPath, kernel) {
        const [id, request] = await until(() => [...payloads].find(([id, value]) => !before.has(id) &&
            value.operation === 'compileCompute' && value.assetPath === assetPath),
        'No Compute compile request reached Unity for ' + assetPath);
        assert.equal(request.kernel, kernel);
        assert.match(request.sourceSha256, /^[0-9a-f]{64}$/);
        return id;
    }
    async function quiet(doc, previousCount) {
        await delay(1400);
        assert.equal(changes.size, previousCount, 'An unrequested Compute compile crossed the Unity bridge');
        assert.deepEqual(problems(doc), []);
    }

    try {
        const initial = changes.size;
        await replace(single, '7u', 'UNDEFINED_COMPUTE_DISABLED');
        await save(single.document);
        await quiet(single.document, initial);

        await configuration.update(setting, true, target);
        const beforeUnsaved = changes.size;
        await replace(single, 'UNDEFINED_COMPUTE_DISABLED', 'UNDEFINED_COMPUTE_SAVED');
        await quiet(single.document, beforeUnsaved);
        await save(single.document);
        await verifyError(single.document, 'UNDEFINED_COMPUTE_SAVED');

        const beforeFix = changes.size;
        await replace(single, 'UNDEFINED_COMPUTE_SAVED', '7u');
        await save(single.document);
        await until(() => changes.size > beforeFix, 'A repaired Compute save did not request compilation');
        await until(() => !problems(single.document).length, 'A repaired Compute save left Problems diagnostics');

        await replace(single, '7u', 'UNDEFINED_COMPUTE_INTERMEDIATE');
        await save(single.document);
        await replace(single, 'UNDEFINED_COMPUTE_INTERMEDIATE', 'UNDEFINED_COMPUTE_FINAL');
        await save(single.document);
        await verifyError(single.document, 'UNDEFINED_COMPUTE_FINAL');
        await delay(700);
        assert.ok(problems(single.document).some(issue => issue.message.includes('UNDEFINED_COMPUTE_FINAL')));
        assert.ok(!problems(single.document).some(issue => issue.message.includes('UNDEFINED_COMPUTE_INTERMEDIATE')));

        const multiple = await open('SaveMultiple.compute');
        const beforeUnselected = changes.size;
        await replace(multiple, '11u', 'UNDEFINED_COMPUTE_UNSELECTED');
        await save(multiple.document);
        await quiet(multiple.document, beforeUnselected);
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectComputeKernel', {name: 'First'}), true);
        const beforeFirst = new Set(changes);
        await replace(multiple, 'UNDEFINED_COMPUTE_UNSELECTED', 'UNDEFINED_COMPUTE_SELECTED');
        await save(multiple.document);
        await verifyError(multiple.document, 'UNDEFINED_COMPUTE_SELECTED');
        await expectRequest(beforeFirst, 'Assets/SaveMultiple.compute', 'First');

        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectComputeKernel', {name: 'Second'}), true);
        const beforeSecond = new Set(changes);
        await replace(multiple, '13u', '14u');
        await save(multiple.document);
        const secondId = await expectRequest(beforeSecond, 'Assets/SaveMultiple.compute', 'Second');
        const success = await until(() => responses.get(secondId), 'Unity did not finish compiling the good sibling Kernel');
        assert.equal(success.ok, true, JSON.stringify(success));
        assert.equal(success.compiled, true, JSON.stringify(success));
        await delay(300);
        assert.deepEqual(problems(multiple.document), [], 'The selected good Kernel retained a sibling Kernel error');

        const include = await open('SaveInclude.compute');
        await replace(include, '// INCLUDE_HOOK', '#include "SaveComputeError.hlsl"');
        await replace(include, '21u', 'ComputeSaveValue()');
        await save(include.document);
        const header = await vscode.workspace.openTextDocument(vscode.Uri.file(realpathSync(
            vscode.Uri.joinPath(root, 'Assets', 'SaveComputeError.hlsl').fsPath)));
        await verifyError(header, 'UNDEFINED_COMPUTE_HEADER');
        assert.deepEqual(problems(include.document), [], 'The include error was published against the Compute root file');
        console.log('ADA_CHECK Saved Compute compilation reports Unity errors at the physical source line and requires a unique or selected Kernel.');
    } finally {
        observer.close();
        observeResponses.close();
        await configuration.update(setting, previous, target);
    }
};
