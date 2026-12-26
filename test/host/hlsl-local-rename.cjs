const assert = require('node:assert/strict');
const {copyFileSync, mkdirSync, readFileSync} = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const shader = await open('HlslLocalRename.shader');
    const include = await open('Shared.hlsl');
    const ambiguous = await open('Ambiguous.hlsl');
    const compute = await open('ExtraConsumer.compute');
    await vscode.window.showTextDocument(shader);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const initial = [shader.getText(), include.getText()];
    const at = (doc, anchor, identifier) => {
        const start = doc.getText().indexOf(anchor);
        assert.ok(start >= 0, anchor);
        return doc.positionAt(start + anchor.lastIndexOf(identifier) + 1);
    };
    const references = (doc, pos) => vscode.commands.executeCommand('vscode.executeReferenceProvider', doc.uri, pos);
    const rename = (doc, pos, name) => vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', doc.uri, pos, name);
    const renameInside = async (doc, pos, name, count) => {
        const edit = await rename(doc, pos, name);
        assert.ok(edit, name);
        assert.deepEqual(edit.entries().map(([uri, changes]) => [uri.toString(), changes.length]), [[doc.uri.toString(), count]]);
        assert.ok(await vscode.workspace.applyEdit(edit));
    };
    const refuse = async (doc, pos, name) => {
        try {
            const edit = await rename(doc, pos, name);
            assert.ok(!edit || !edit.entries().length, 'Unsafe rename produced edits for ' + name);
        } catch (error) {
            if (error.code === 'ERR_ASSERTION') throw error;
            assert.match(String(error), /HLSL name|rename|Rename/);
        }
    };

    const outer = at(shader, 'data.shade = shade;', 'shade');
    const prepared = await vscode.commands.executeCommand('vscode.prepareRename', shader.uri, outer);
    assert.equal(shader.getText(prepared.range), 'shade');
    assert.equal(prepared.placeholder, 'shade');
    const uses = await references(shader, outer);
    assert.equal(uses.length, 3);
    assert.ok(uses.every(location => location.uri.fsPath === shader.uri.fsPath));
    const [definition] = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', shader.uri, outer);
    assert.match(shader.lineAt(definition.range.start.line).text, /EvaluateMain\(float shade\)/);
    await refuse(shader, outer, 'green');
    await refuse(ambiguous, at(ambiguous, 'return value;', 'value'), 'newValue');

    const includeUse = at(include, 'return shade;', 'shade');
    const includeRefs = await references(include, includeUse);
    assert.equal(includeRefs.length, 2);
    assert.ok(includeRefs.every(location => location.uri.fsPath === include.uri.fsPath));
    await refuse(include, includeUse, 'RENAMED_BY_COMPUTE');
    assert.deepEqual([shader.getText(), include.getText()], initial);

    await renameInside(shader, outer, 'primaryShade', 3);
    assert.match(shader.getText(), /data\.shade = primaryShade/);
    assert.match(shader.getText(), /float shade = 1\.0 - data\.shade/);
    assert.equal(include.isDirty, false);
    await renameInside(shader, at(shader, 'green = shade;', 'shade'), 'shadowShade', 2);
    await renameInside(shader, at(shader, 'blue += index;', 'index'), 'sampleIndex', 4);
    await renameInside(include, includeUse, 'includeShadeValue', 2);
    const computeSource = compute.getText();
    await renameInside(compute, at(compute, 'Result[oldIndex] = oldIndex;', 'oldIndex'), 'resultIndex', 3);
    assert.match(compute.getText(), /Result\[resultIndex\] = resultIndex/);
    assert.equal(readFileSync(compute.uri.fsPath, 'utf8'), computeSource);
    assert.match(shader.getText(), /for \(int sampleIndex = 0; sampleIndex < 2; \+\+sampleIndex\)/);
    assert.match(shader.getText(), /float shade;/);
    assert.match(include.getText(), /return includeShadeValue/);
    assert.deepEqual([shader, include].map(doc => readFileSync(doc.uri.fsPath, 'utf8')), initial);
    const output = process.env.ADA_HLSL_LOCAL_RESULT;
    if (output) {
        mkdirSync(output, {recursive:true});
        for (const doc of [shader, include]) {
            assert.ok(await doc.save());
            copyFileSync(doc.uri.fsPath, path.join(output, path.basename(doc.uri.fsPath)));
        }
    }
    console.log('ADA_CHECK HLSL local references and rename preserve shadowing, members, loop scope and include boundaries.');
};
