const assert = require('node:assert/strict');
const {readFileSync, readdirSync, realpathSync, writeFileSync} = require('node:fs');
const {join} = require('node:path');
const vscode = require('vscode');

const options = {tabSize: 2, insertSpaces: true};

function expected(source, indent) {
    return source.split('\n').map((line, i) => ' '.repeat(indent[i] ?? 0) + line.trimStart()).join('\n');
}

async function format(doc, range) {
    const args = range ? [doc.uri, range, options] : [doc.uri, options];
    return (await vscode.commands.executeCommand(
        range ? 'vscode.executeFormatRangeProvider' : 'vscode.executeFormatDocumentProvider', ...args)) ?? [];
}

async function apply(doc, edits) {
    if (!edits.length) return;
    const workspaceEdit = new vscode.WorkspaceEdit();
    workspaceEdit.set(doc.uri, edits);
    assert.ok(await vscode.workspace.applyEdit(workspaceEdit));
}

async function reset(doc, source) {
    await apply(doc, [vscode.TextEdit.replace(
        new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), source)]);
}

exports.run = async () => {
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const doc = await open('Guard.hlsl');
    await vscode.window.showTextDocument(doc);
    const source = doc.getText();
    const config = vscode.workspace.getConfiguration('unityShaderAda.formatting', doc.uri);
    const set = (key, value) => config.update(key, value, vscode.ConfigurationTarget.Workspace);
    assert.equal(config.get('indentIncludeGuard'), true);
    assert.equal(config.get('preprocessorStyle'), 'hierarchy');
    await set('indentCbuffer', true);

    const withGuard = expected(source, [0, 0, 2, 2, 4, 2, 2, 4, 6, 4, 2, 4, 6, 4, 2, 0]);
    const withoutGuard = expected(source, [0, 0, 0, 0, 2, 0, 0, 2, 4, 2, 0, 2, 4, 2, 0, 0]);
    await apply(doc, await format(doc));
    assert.equal(doc.getText(), withGuard, 'default hierarchy keeps the outer guard indentation');
    assert.deepEqual(await format(doc), []);

    await set('indentIncludeGuard', false);
    await apply(doc, await format(doc));
    assert.equal(doc.getText(), withoutGuard, 'opt-out leaves nested #if and CBUFFER levels intact');
    assert.deepEqual(await format(doc), []);

    for (const extension of ['cginc', 'hlsli', 'hlslinc']) {
        const alias = await open('Guard.' + extension);
        await vscode.window.showTextDocument(alias);
        await apply(alias, await format(alias));
        assert.equal(alias.getText(), withoutGuard, alias.fileName);
        assert.deepEqual(await format(alias), []);
    }

    await vscode.window.showTextDocument(doc);
    await reset(doc, source);
    const selection = new vscode.Range(8, 0, 9, 0);
    const scoped = await format(doc, selection);
    assert.ok(scoped.length > 0);
    assert.ok(scoped.every(edit => selection.contains(edit.range)));
    await apply(doc, scoped);
    const ranged = source.split('\n');
    ranged[8] = '    return 1;';
    assert.equal(doc.getText(), ranged.join('\n'), 'range uses guard-aware depth and leaves other lines untouched');

    for (const style of ['followCode', 'flushLeft', 'preservePreprocessor']) {
        await set('preprocessorStyle', style);
        await reset(doc, source);
        await set('indentIncludeGuard', true);
        await apply(doc, await format(doc));
        const baseline = doc.getText();
        await reset(doc, source);
        await set('indentIncludeGuard', false);
        await apply(doc, await format(doc));
        assert.equal(doc.getText(), baseline, style);
        assert.deepEqual(await format(doc), [], style + ' idempotence');
    }

    await set('preprocessorStyle', 'hierarchy');
    for (const name of ['Partial.hlsl', 'Ordinary.compute']) {
        const control = await open(name);
        await vscode.window.showTextDocument(control);
        await apply(control, await format(control));
        assert.match(control.getText(), /^ {2}#define ADA_INCLUDE_GUARD_FIXTURE$/m, name);
        assert.match(control.getText(), /^ {4}float4 _Tint;$/m, name);
        assert.deepEqual(await format(control), []);
    }

    await vscode.window.showTextDocument(doc);
    await reset(doc, source);
    await apply(doc, await format(doc));
    assert.equal(doc.getText(), withoutGuard);
    assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), source);
    const output = process.env.ADA_INCLUDE_GUARD_OUTPUT && realpathSync(process.env.ADA_INCLUDE_GUARD_OUTPUT);
    if (output) {
        assert.deepEqual(readdirSync(output), [], 'Expected an existing empty include-guard output directory');
        writeFileSync(join(output, 'Guard.original.hlsl'), source, {flag: 'wx'});
        writeFileSync(join(output, 'Guard.formatted.hlsl'), doc.getText(), {flag: 'wx'});
    }
    console.log('ADA_CHECK include guard formatting, equivalent styles, extension coverage, CBUFFER, source controls and exact range');
};
