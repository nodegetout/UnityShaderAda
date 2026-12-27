const assert = require('node:assert/strict');
const {readFileSync, realpathSync, watch} = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

async function until(read, message, timeout = 20000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const result = read();
        if (result) return result;
        await delay(50);
    }
    assert.fail(message);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const uri = vscode.Uri.file(realpathSync(vscode.Uri.joinPath(root, 'Assets', 'AutoCompile.shader').fsPath));
    const editor = await vscode.window.showTextDocument(uri);
    const doc = editor.document;
    const workspace = vscode.ConfigurationTarget.WorkspaceFolder;
    const configuration = vscode.workspace.getConfiguration('unityShaderAda', uri);
    const key = 'compileOnSave';
    const previous = configuration.inspect(key)?.workspaceFolderValue;
    assert.equal(configuration.get(key), false);
    const diagnose = () => vscode.languages.getDiagnostics(uri)
        .filter(diagnostic => diagnostic.source === 'Unity live compiler');
    const errorFor = token => diagnose().find(issue => issue.severity === vscode.DiagnosticSeverity.Error && issue.message.includes(token));
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();

    const queue = path.join(root.fsPath, 'Temp', 'UnityShaderAda', 'v1', 'requests');
    const requests = new Set();
    const payloads = new Map();
    const observer = watch(queue, (_event, name) => {
        if (!name || !/^[a-f0-9]{32}\.json(?:\.tmp)?$/.test(name)) return;
        const id = name.split('.')[0];
        requests.add(id);
        try { payloads.set(id, JSON.parse(readFileSync(path.join(queue, name), 'utf8'))); }
        catch (error) {
            if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
        }
    });
    const body = 'float4(0.2, 0.5, 1, 1)';
    const first = 'UNDEFINED_SAVE_FIRST';
    const intermediate = 'UNDEFINED_SAVE_INTERMEDIATE';
    const final = 'UNDEFINED_SAVE_FINAL';
    async function replace(from, to) {
        const at = doc.getText().indexOf(from);
        assert.ok(at >= 0, from);
        editor.selection = new vscode.Selection(doc.positionAt(at), doc.positionAt(at));
        assert.ok(await editor.edit(edit => edit.replace(new vscode.Range(doc.positionAt(at), doc.positionAt(at + from.length)), to)));
        assert.ok(doc.isDirty);
    }
    async function saved() {
        assert.ok(await doc.save());
        assert.equal(doc.isDirty, false);
    }
    async function quiet(before) {
        await delay(1400);
        assert.equal(requests.size, before, 'An unexpected live bridge request was published');
        assert.equal(diagnose().length, 0, 'Unexpected Problems diagnostics');
    }
    async function verifiedError(token) {
        const issue = await until(() => errorFor(token), 'No Unity live compiler diagnostic for ' + token);
        assert.match(doc.lineAt(issue.range.start.line).text, new RegExp(token));
    }

    try {
        const beforeDefaultSave = requests.size;
        await replace(body, first);
        await saved();
        await quiet(beforeDefaultSave);
        const manual = await vscode.commands.executeCommand('unityShaderAda.compileShaderPass', {uri, passIndex: 0});
        assert.equal(manual?.compiled, false, JSON.stringify(manual));
        await verifiedError(first);
        await vscode.commands.executeCommand('unityShaderAda.clearUnityCompilerDiagnostics');
        assert.equal(diagnose().length, 0);

        await configuration.update(key, true, workspace);
        const pragma = doc.positionAt(doc.getText().indexOf('#pragma multi_compile'));
        editor.selection = new vscode.Selection(pragma, pragma);
        const groupId = JSON.stringify(['multi_compile', ['LIVE_RED'], true]);
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariant', {groupId, keyword: 'LIVE_RED'}), true);
        const beforeUnsaved = requests.size;
        // Put the error in the fragment function body before its variant-dependent return.
        await replace(first, body);
        await replace('            #if defined(LIVE_RED)', '            ' + first + ';\n            #if defined(LIVE_RED)');
        await quiet(beforeUnsaved);
        const beforeFirst = new Set(requests);
        await saved();
        await verifiedError(first);
        const request = await until(() => [...payloads].find(([id, value]) => !beforeFirst.has(id) &&
            value.operation === 'compile' && value.assetPath === 'Assets/AutoCompile.shader')?.[1],
        'No automatic compile request was observed for the selected Pass');
        assert.equal(request.passIndex, 0);
        assert.deepEqual(request.keywords, ['LIVE_RED']);

        const beforeFixed = requests.size;
        await replace('            ' + first + ';\n', '');
        await saved();
        await until(() => requests.size > beforeFixed, 'The fixed source did not request automatic compilation');
        await until(() => diagnose().length === 0, 'Compilation diagnostics did not clear after fixing the source');

        await replace(body, intermediate);
        await saved();
        await replace(intermediate, final);
        await replace('            #if defined(LIVE_RED)', '            ' + final + ';\n            #if defined(LIVE_RED)');
        await replace('return ' + final + ';', 'return ' + body + ';');
        await saved();
        await verifiedError(final);
        await delay(700);
        assert.ok(!errorFor(intermediate));
        assert.ok(errorFor(final), 'A previous save replaced the final compiler diagnostics');

        await configuration.update(key, false, workspace);
        await vscode.commands.executeCommand('unityShaderAda.clearUnityCompilerDiagnostics');
        const beforeDisabledSave = requests.size;
        await replace(final, 'UNDEFINED_SAVE_DISABLED');
        await saved();
        await quiet(beforeDisabledSave);
        const manualWhileDisabled = await vscode.commands.executeCommand('unityShaderAda.compileShaderPass', {uri, passIndex: 0});
        assert.equal(manualWhileDisabled?.compiled, false, JSON.stringify(manualWhileDisabled));
        await verifiedError('UNDEFINED_SAVE_DISABLED');
        console.log('ADA_CHECK Save compilation honors the selected variant, saved source, final revision, and opt-in setting.');
    } finally {
        observer.close();
        await configuration.update(key, previous, workspace);
    }
};
