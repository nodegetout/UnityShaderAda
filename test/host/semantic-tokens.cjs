const assert = require('node:assert/strict');
const vscode = require('vscode');

async function verifyTokens(uri, anchors) {
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document);
    const source = document.getText();
    const expected = anchors.flatMap(([anchor, entries]) => {
        const position = source.indexOf(anchor);
        assert.ok(position >= 0, anchor);
        return entries.map(([name, kind]) => {
            const relative = anchor.indexOf(name);
            assert.ok(relative >= 0, name);
            const start = position + relative;
            return {start, end: start + name.length, name, kind};
        });
    }).sort((left, right) => left.start - right.start);

    const legend = await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokensLegend', uri);
    assert.ok(legend, 'A document semantic token legend is required');
    const modifier = legend.tokenModifiers.indexOf('defaultLibrary');
    assert.ok(modifier >= 0 && modifier < 32, 'Semantic legend must advertise defaultLibrary');
    const tokens = await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokens', uri);
    assert.ok(tokens, 'A document semantic token response is required');
    assert.equal(tokens.data.length % 5, 0);

    const actual = [];
    let line = 0;
    let character = 0;
    for (let index = 0; index < tokens.data.length; index += 5) {
        const [deltaLine, deltaCharacter, length, tokenType, modifiers] = tokens.data.slice(index, index + 5);
        line += deltaLine;
        character = deltaLine ? deltaCharacter : character + deltaCharacter;
        if (!((modifiers >>> modifier) & 1)) continue;
        const start = document.offsetAt(new vscode.Position(line, character));
        const end = document.offsetAt(new vscode.Position(line, character + length));
        assert.equal(end - start, length, 'Token spans stay on a single line');
        actual.push({start, end, name: source.slice(start, end), kind: legend.tokenTypes[tokenType]});
    }
    assert.deepEqual(actual, expected, uri.fsPath);
}

exports.run = async () => {
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    assert.ok(extension);
    await extension.activate();
    const root = vscode.workspace.workspaceFolders[0].uri;
    await verifyTokens(vscode.Uri.joinPath(root, 'Assets', 'Semantic.shader'), [
        ['Shadowed(float4 position : SV_Position) : SV_Target0', [['SV_Position', 'enumMember'], ['SV_Target0', 'enumMember']]],
        ['saturate(_Time.x) + dot(2.0, 3.0)', [['_Time', 'variable']]],
        ['mul(UNITY_MATRIX_MVP, position);', [['mul', 'function']]],
        ['return lerp(projected, position, amount);', [['lerp', 'function']]],
        ['Library(float4 position : SV_Position) : SV_Target0', [['SV_Position', 'enumMember'], ['SV_Target0', 'enumMember']]],
        ['saturate(_Time.y) + dot(position.xyz, position.xyz)', [['saturate', 'function'], ['_Time', 'variable'], ['dot', 'function']]],
        ['return mul(UNITY_MATRIX_MVP, position) * amount;', [['mul', 'function'], ['UNITY_MATRIX_MVP', 'macro']]],
    ]);
    await verifyTokens(vscode.Uri.joinPath(root, 'Assets', 'Kernel.compute'), [
        ['index : SV_DispatchThreadID', [['SV_DispatchThreadID', 'enumMember']]],
        ['saturate(index.x + _Time.x)', [['saturate', 'function'], ['_Time', 'variable']]],
    ]);
    console.log('PASS: semantic token kinds, defaultLibrary modifier, Pass shadows and exact UTF-16 spans.');
};
