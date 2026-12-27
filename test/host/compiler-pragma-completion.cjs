const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

function at(doc, anchor, offset) {
    const index = doc.getText().indexOf(anchor);
    assert.ok(index >= 0, JSON.stringify(anchor));
    return doc.positionAt(index + offset);
}
async function provider(name, doc, position) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(name, doc.uri, position);
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(name + ' canceled at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
            await delay(125 * attempt);
        }
    }
}
async function complete(doc, anchor, advance = anchor.length) {
    const result = await provider('vscode.executeCompletionItemProvider', doc, at(doc, anchor, advance));
    return new Map((result?.items ?? []).map(item => [typeof item.label === 'string' ? item.label : item.label.label, item]));
}
function choices(items, present, absent = []) {
    for (const name of present) assert.ok(items.has(name), 'Expected ' + name + '; offered ' + [...items.keys()].join(', '));
    for (const name of absent) assert.ok(!items.has(name), 'Unexpected choice ' + name);
}

async function exactReplacement(doc, anchor, token, inside) {
    const tokenStart = anchor.indexOf(token);
    assert.ok(tokenStart >= 0, token);
    const result = await complete(doc, anchor, tokenStart + inside);
    choices(result, [token]);
    const item = result.get(token);
    const replace = item.range?.replacing ?? item.range;
    assert.ok(replace);
    assert.equal(doc.getText(replace), token);
    assert.ok(replace.start.isEqual(at(doc, anchor, tokenStart)));
    assert.ok(replace.end.isEqual(at(doc, anchor, tokenStart + token.length)));
}

async function documented(doc, anchor, value, explanation) {
    const results = await provider('vscode.executeHoverProvider', doc, at(doc, anchor, anchor.indexOf(value) + 1)) ?? [];
    const text = results.flatMap(hit => hit.contents.map(part => typeof part === 'string' ? part : part.value)).join('\n');
    assert.ok(text.toLowerCase().includes(value.toLowerCase()), 'Hover should identify ' + value + ': ' + text);
    assert.match(text, explanation, value);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.workspace.getConfiguration('editor').update(
        'wordBasedSuggestions', 'off', vscode.ConfigurationTarget.Workspace);
    const [shader, compute] = await Promise.all([open('CompilerOptions.shader'), open('CompilerOptions.compute')]);
    const originals = [shader, compute].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    await vscode.window.showTextDocument(shader);
    assert.equal(shader.eol, vscode.EndOfLine.CRLF);

    const shaderModel = '#pragma target 4.5 // MODEL';
    await exactReplacement(shader, shaderModel, '4.5', 2);
    await exactReplacement(shader, '#pragma only_renderers metal  glcore', 'metal', 2);
    choices(await complete(shader, '#pragma require \r\n', '#pragma require '.length), ['integers', 'compute', '2darray']);
    choices(await complete(shader, '#pragma require integers  compute', '#pragma require integers '.length),
        ['2darray'], ['integers', 'compute']);
    choices(await complete(shader, '#pragma only_renderers metal  glcore', '#pragma only_renderers metal '.length),
        ['vulkan'], ['metal', 'glcore']);
    choices(await complete(shader, '#pragma exclude_renderers vulkan  metal', '#pragma exclude_renderers vulkan '.length),
        ['glcore'], ['vulkan', 'metal']);
    const continued = '#pragma only_renderers metal \\\r\n                glcore ';
    choices(await complete(shader, continued), ['vulkan'], ['metal', 'glcore']);

    choices(await complete(shader, '#pragma require integers : A_USED  A_OTHER', '#pragma require integers : A_USED '.length),
        ['A_VISIBLE'], ['A_USED', 'A_OTHER', 'B_ONLY', 'compute']);
    choices(await complete(shader, '#pragma target 4.5 \r\n', '#pragma target 4.5 '.length),
        ['A_USED', 'A_OTHER', 'A_VISIBLE'], ['B_ONLY', '4.5']);
    choices(await complete(shader, '#pragma require integers : \r\n', '#pragma require integers : '.length),
        ['B_ONLY'], ['A_USED', 'A_OTHER', 'A_VISIBLE']);
    choices(await complete(shader, '// #pragma target 4.5', '// #pragma target 4.'.length), [], ['4.5']);

    await documented(shader, shaderModel, '4.5', /shader model|target|compute|Unity/i);
    await documented(shader, '#pragma only_renderers metal  glcore', 'metal', /Apple|graphics API|renderer|Unity/i);
    await documented(shader, '#pragma require integers  compute', 'integers', /32-bit|integer arithmetic|shader feature|Unity/i);

    await vscode.window.showTextDocument(compute);
    await exactReplacement(compute, '#pragma target 4.5 // COMPUTE MODEL', '4.5', 2);
    choices(await complete(compute, '#pragma require integers \r\n', '#pragma require integers '.length),
        ['compute', '2darray'], ['integers']);
    choices(await complete(compute, '#pragma only_renderers metal \r\n', '#pragma only_renderers metal '.length),
        ['vulkan', 'glcore'], ['metal']);

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK compiler pragma models, feature/renderer options, Pass-local slots, continuation and documentation');
};
