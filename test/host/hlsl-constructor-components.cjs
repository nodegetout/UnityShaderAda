const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const code = 'hlsl-constructor-components';
const diagnostics = doc => vscode.languages.getDiagnostics(doc.uri).filter(issue => issue.code === code);

async function assertWarnings(doc, expectedWarnings) {
    const expected = expectedWarnings.map(([expression, type, actual, count]) => {
        const initial = doc.getText().indexOf(expression);
        const relative = expression.indexOf(type);
        assert.ok(initial >= 0 && relative >= 0, expression);
        const start = initial + relative;
        const range = new vscode.Range(doc.positionAt(start), doc.positionAt(start + type.length));
        return {type, actual, count, range};
    });

    const deadline = Date.now() + 10000;
    let warnings = diagnostics(doc);
    while (!warnings.length && Date.now() < deadline) {
        await delay(75);
        warnings = diagnostics(doc);
    }
    assert.equal(warnings.length, expected.length, doc.fileName);
    for (const {type, actual, count, range} of expected) {
        const warning = warnings.find(issue => issue.range.isEqual(range));
        assert.ok(warning, 'Expected a warning on the exact ' + type + ' constructor token');
        assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
        assert.equal(doc.getText(warning.range), type);
        assert.match(warning.message, new RegExp('\\b' + actual + '\\b'));
        assert.match(warning.message, new RegExp('\\b' + count + '\\b'));
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const clean = await Promise.all([
        'ConstructorComponents.shader', 'ConstructorComponents.hlsl', 'ConstructorComponents.compute'
    ].map(open));
    const cases = [
        ['BadVectorShort.shader', [['float4(float2(0, 1), 0.0)', 'float4', 3, 4]]],
        ['BadVectorLong.shader', [['float3(float2(0, 1), float2(2, 3))', 'float3', 4, 3]]],
        ['BadMatrix.shader', [['float2x2(float2(1, 0), 1.0)', 'float2x2', 3, 4]]],
        ['BadNested.shader', [['float4(float3(float2(0, 1), float2(2, 3)), 1.0)', 'float3', 4, 3]]],
        ['ProbeVectorEmpty.shader', [['float4()', 'float4', 0, 4]]],
        ['ProbeHlslVectorSplat.shader', [['float4(0.25)', 'float4', 1, 4]]],
        ['ConstructorControls.hlsl', [
            ['float3(1.0, 2.0)', 'float3', 2, 3],
            ['float4(0.5)', 'float4', 1, 4],
        ]],
    ];
    const rejected = await Promise.all(cases.map(async ([name, expected]) => [await open(name), expected]));
    const variant = await open('ConstructorVariant.shader');
    const originals = [...clean, ...rejected.map(([doc]) => doc), variant].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);

    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, expected] of rejected) {
        await vscode.window.showTextDocument(doc);
        await assertWarnings(doc, expected);
    }
    for (const doc of clean) assert.deepEqual(diagnostics(doc), [], doc.fileName);

    const editor = await vscode.window.showTextDocument(variant);
    const expression = 'float4(float2(1, 0), 0.0)';
    const offset = variant.getText().indexOf(expression);
    assert.ok(offset >= 0, expression);
    const caret = variant.positionAt(offset + 1);
    editor.selection = new vscode.Selection(caret, caret);
    const choose = selection => vscode.commands.executeCommand('unityShaderAda.selectVariant', selection);
    const groupId = JSON.stringify(['multi_compile_local', ['CONSTRUCTOR_SHORT'], true]);
    assert.equal(await choose({mode: 'default'}), true);
    assert.deepEqual(diagnostics(variant), []);
    assert.equal(await choose({groupId, keyword: 'CONSTRUCTOR_SHORT'}), true);
    await assertWarnings(variant, [[expression, 'float4', 3, 4]]);
    assert.equal(await choose({groupId, keyword: ''}), true);
    const deadline = Date.now() + 10000;
    while (diagnostics(variant).length && Date.now() < deadline) await delay(75);
    assert.deepEqual(diagnostics(variant), [], 'Clearing the keyword should clear the constructor warning');

    for (const [doc, version, original] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK vector and matrix constructor counts, exact warning tokens and conservative HLSL controls');
};
