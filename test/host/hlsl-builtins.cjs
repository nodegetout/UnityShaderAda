const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const asset = name => vscode.Uri.joinPath(root, 'Assets', name + '.shader');
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const open = async name => {
        const doc = await vscode.workspace.openTextDocument(asset(name));
        const editor = await vscode.window.showTextDocument(doc);
        return {doc, editor};
    };
    const where = (doc, text, displacement = 0) => {
        const offset = doc.getText().indexOf(text);
        assert.ok(offset >= 0, text);
        return doc.positionAt(offset + displacement);
    };
    const signature = (doc, text, displacement) => vscode.commands.executeCommand(
        'vscode.executeSignatureHelpProvider', doc.uri, where(doc, text, displacement));
    const hover = async (doc, text) => {
        const hits = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider', doc.uri, where(doc, text, 1));
        return hits.flatMap(hit => hit.contents.map(item => typeof item === 'string' ? item : item.value)).join('\n');
    };

    const {doc: good} = await open('BuiltinGood');
    assert.match(await hover(good, 'lerp('), /interpolat/i);
    assert.match(await hover(good, 'dot('), /dot product/i);
    assert.match(await hover(good, 'SV_Target'), /render target/i);
    const lerp = await signature(good, '0.5);');
    assert.match(lerp.signatures[lerp.activeSignature].label, /\blerp\(/);
    assert.equal(lerp.activeParameter, 2);
    const dot = await signature(good, 'float2(3.0, 4.0)');
    assert.match(dot.signatures[dot.activeSignature].label, /\bdot\(/);
    assert.equal(dot.activeParameter, 1);
    const complete = (doc, caret) => vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, caret, undefined, 50);
    const label = item => typeof item.label === 'string' ? item.label : item.label.label;
    const semantics = await complete(good, where(good, 'SV_Target', 6));
    const target = semantics.items.find(item => label(item) === 'SV_Target0');
    assert.ok(target, 'A render-target index should be offered in a semantic slot');
    assert.equal(good.getText(target.range?.replacing ?? target.range), 'SV_Target');
    const existingCall = await complete(good, where(good, 'lerp(', 3));
    assert.equal(existingCall.items.find(item => label(item) === 'lerp')?.insertText, 'lerp');

    const {doc: bad} = await open('BuiltinBad');
    const intrinsicWarning = doc => vscode.languages.getDiagnostics(doc.uri).filter(diagnostic =>
        diagnostic.severity === vscode.DiagnosticSeverity.Warning && /\blerp\b/i.test(diagnostic.message));
    for (let attempt = 0; !intrinsicWarning(bad).length && attempt < 100; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    const diagnostics = intrinsicWarning(bad);
    assert.equal(diagnostics.length, 1);
    assert.equal(bad.getText(diagnostics[0].range), 'lerp');
    assert.match(diagnostics[0].message, /\b3\b/);
    assert.deepEqual(intrinsicWarning(good), []);

    const {doc: shadow} = await open('BuiltinShadow');
    assert.doesNotMatch(await hover(shadow, 'lerp(0.0'), /interpolat/i);
    const macroHelp = await signature(shadow, '1.0);');
    assert.ok(!macroHelp?.signatures.some(item => /interpolat/i.test(String(item.documentation?.value ?? item.documentation))));
    assert.deepEqual(intrinsicWarning(shadow), []);

    const fixed = asset('BuiltinFixed');
    await vscode.workspace.fs.writeFile(fixed, Buffer.from(bad.getText()
        .replace('BuiltinBad', 'BuiltinFixed').replace('lerp(0.0, 1.0)', 'ler')));
    const {doc, editor} = await open('BuiltinFixed');
    const prefix = 'ler;';
    const caret = where(doc, prefix, prefix.length - 1);
    const completion = await complete(doc, caret);
    const snippet = completion.items.find(item => label(item) === 'lerp' && item.insertText instanceof vscode.SnippetString);
    assert.ok(snippet, 'lerp should expose a snippet completion');
    const replace = snippet.range?.replacing ?? snippet.range;
    assert.equal(doc.getText(replace), 'ler');
    assert.ok(await editor.insertSnippet(snippet.insertText, replace));
    const inserted = /lerp\(([^;]*)\);/.exec(doc.getText());
    assert.ok(inserted, 'snippet should insert a call');
    assert.equal(inserted[1].split(',').length, 3);
    assert.ok(!editor.selection.isEmpty, 'first snippet tab stop should be selected');

    const argsStart = doc.positionAt(inserted.index + 'lerp('.length);
    const argsEnd = doc.positionAt(inserted.index + 'lerp('.length + inserted[1].length);
    assert.ok(await editor.edit(edit => edit.replace(new vscode.Range(argsStart, argsEnd), '0.0, 1.0, 0.5')));
    assert.ok(await doc.save());
    assert.match(doc.getText(), /lerp\(0\.0, 1\.0, 0\.5\)/);
    console.log('ADA_CHECK intrinsic/semantic hover, signature help, snippet insertion, arity warning and macro shadowing');
};
