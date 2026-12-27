const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

async function until(label, read, ready) {
    const deadline = Date.now() + 7000;
    for (;;) {
        try {
            const result = await read();
            if (ready(result)) return result;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled || Date.now() >= deadline) throw new Error(label, {cause: error});
        }
        if (Date.now() >= deadline) throw new Error(label);
        await delay(100);
    }
}

async function typeAt(editor, position, text) {
    editor.selection = new vscode.Selection(position, position);
    // Flush the selection to the workbench before sending a separate typing command.
    await vscode.commands.executeCommand('cursorEnd');
    assert.ok(editor.selection.active.isEqual(position));
    const document = editor.document;
    const offset = document.offsetAt(position);
    let typed = false;
    const listener = vscode.workspace.onDidChangeTextDocument(event => {
        if (event.document === document && event.contentChanges.some(change =>
            change.rangeOffset === offset && change.rangeLength === 0 && change.text === text)) typed = true;
    });
    try {
        await vscode.commands.executeCommand('type', {text});
        await until('Typing did not edit the expected marker at ' + position.line + ':' + position.character,
            () => typed, Boolean);
    } finally {
        listener.dispose();
    }
}

async function generate(editor, declaration, character, ready) {
    const doc = editor.document;
    const before = doc.getText();
    const declarationOffset = before.indexOf(declaration);
    assert.ok(declarationOffset >= 0, declaration);
    const current = doc.positionAt(declarationOffset).line;
    const trigger = doc.lineAt(current - 1);
    const begin = doc.offsetAt(trigger.range.start);
    assert.equal(trigger.text.trim(), '//');
    await typeAt(editor, trigger.range.end, character);
    const inserted = await until('No generated comment above ' + declaration, () => {
        const after = doc.getText();
        const definitionStart = after.indexOf(declaration);
        return after.slice(begin, definitionStart);
    }, ready);
    const after = doc.getText();
    assert.equal(after.slice(0, begin), before.slice(0, begin));
    assert.equal(after.slice(begin + inserted.length), before.slice(declarationOffset));
    const summaryLine = inserted.split('\n')[1];
    await until('Generated summary caret did not settle above ' + declaration,
        () => editor.selection, selection =>
            selection.isEmpty && selection.active.line === current &&
            selection.active.character === summaryLine.length &&
            doc.lineAt(selection.active.line).text === summaryLine);
    return inserted;
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const [header, shader] = await Promise.all(['GeneratedDocs.hlsl', 'GeneratedDocs.shader'].map(open));
    const headerBytes = readFileSync(header.uri.fsPath);
    const shaderBytes = readFileSync(shader.uri.fsPath);
    const editor = await vscode.window.showTextDocument(header);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const xml = await generate(editor, 'float GeneratedTone(float intensity, float bias)', '/',
        text => text.includes('<returns>'));
    assert.equal(xml, [
        '/// <summary>',
        '/// ',
        '/// </summary>',
        '/// <param name="intensity"></param>',
        '/// <param name="bias"></param>',
        '/// <returns></returns>',
        ''
    ].join('\n'));
    assert.equal(editor.selection.isEmpty, true);
    assert.equal(header.lineAt(editor.selection.active.line).text, '/// ');
    assert.equal(editor.selection.active.character, 4);

    const field = await generate(editor, '    float weight;', '*', text => text.includes('@brief'));
    assert.equal(field, ['    /**', '     * @brief ', '     */', ''].join('\n'));
    const global = await generate(editor, 'static const float GeneratedGain = 0.5;', '/',
        text => text.includes('</summary>'));
    assert.equal(global, ['/// <summary>', '/// ', '/// </summary>', ''].join('\n'));

    const inlineBefore = header.getText();
    const inlineLine = header.positionAt(inlineBefore.indexOf('float InlineControl')).line;
    await typeAt(editor, header.lineAt(inlineLine).range.end, '/');
    assert.equal(header.getText(), inlineBefore.replace('return intensity; } //', 'return intensity; } ///'));

    await vscode.window.showTextDocument(shader);
    for (const [name, summary, parameter, returns] of [
        ['XmlTone', 'Scales the illumination.', 'Incoming illumination.', 'Scaled illumination.'],
        ['DoxygenTone', 'Shifts the illumination.', 'Incoming intensity for shifting.', 'Shifted illumination.']
    ]) {
        const offset = shader.getText().indexOf(name + '(0.5)');
        assert.ok(offset >= 0, name);
        const signaturePosition = shader.positionAt(offset + name.length + 1);
        const signatures = await until('Missing structured signature for ' + name,
            () => vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', shader.uri, signaturePosition),
            result => result?.signatures.some(item => item.documentation?.includes?.(summary)));
        const signature = signatures.signatures.find(item => item.label === 'float ' + name + '(float intensity)');
        assert.ok(signature);
        assert.equal(typeof signature.documentation, 'string');
        assert.ok(signature.documentation.includes('Returns: ' + returns));
        assert.equal(signature.parameters[0].documentation, parameter);

        const hoverPosition = shader.positionAt(offset + 1);
        const hoverText = await until('Missing documented hover for ' + name, async () => {
            const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', shader.uri, hoverPosition);
            return hovers?.flatMap(hover => hover.contents.map(item => typeof item === 'string' ? item : item.value)).join('\n');
        }, result => result?.replace(/\\([.()[\]{}*+_!\-])/g, '$1').includes(summary));
        assert.ok(hoverText.includes(signature.label));
    }
    assert.deepEqual(readFileSync(header.uri.fsPath), headerBytes);
    assert.deepEqual(readFileSync(shader.uri.fsPath), shaderBytes);
    if (process.env.ADA_HLSL_DOC_OUTPUT) {
        assert.equal(await header.save(), true);
        assert.equal(readFileSync(header.uri.fsPath, 'utf8'), header.getText());
        assert.deepEqual(readFileSync(shader.uri.fsPath), shaderBytes);
    }
    console.log('ADA_CHECK typed HLSL documentation generation and structured XML/Doxygen help');
};
