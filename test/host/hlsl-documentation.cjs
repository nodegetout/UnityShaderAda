const assert = require('node:assert/strict');
const {realpathSync} = require('node:fs');
const vscode = require('vscode');

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const assets = vscode.Uri.joinPath(root, 'Assets');
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(assets, 'Documented.shader'));
    const include = vscode.Uri.joinPath(assets, 'Documented.hlsl');
    const editor = await vscode.window.showTextDocument(doc);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    function position(marker, delta) {
        const offset = doc.getText().indexOf(marker);
        assert.ok(offset >= 0, marker);
        return doc.positionAt(offset + delta);
    }

    async function signatures(call) {
        const afterOpen = call.indexOf('(') + 1;
        const help = await vscode.commands.executeCommand(
            'vscode.executeSignatureHelpProvider', doc.uri, position(call, afterOpen));
        assert.ok(help?.signatures.length, 'Missing signatures for ' + call);
        assert.equal(help.activeParameter, 0);
        return help.signatures;
    }

    async function definition(call) {
        const hits = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider', doc.uri, position(call, 1));
        assert.equal(hits.length, 1, 'Expected a unique definition for ' + call);
        return hits[0];
    }

    async function hover(call) {
        const hits = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider', doc.uri, position(call, 1));
        return hits.flatMap(hit => hit.contents.map(item => typeof item === 'string' ? item : item.value)).join('\n');
    }

    function check(signature, {label, summary, parameter, returns}) {
        assert.ok(signature, 'Missing documented signature ' + label);
        assert.equal(signature.label, label);
        assert.equal(typeof signature.documentation, 'string', 'Expected plain-text signature documentation');
        assert.ok(signature.documentation.includes(summary), signature.documentation);
        assert.ok(signature.documentation.includes('Returns: ' + returns), signature.documentation);
        assert.equal(signature.parameters.length, 1);
        assert.equal(signature.parameters[0].documentation, parameter);
    }

    const brightness = 'ApplyBrightness(0.4)';
    assert.equal(realpathSync((await definition(brightness)).uri.fsPath), realpathSync(include.fsPath));
    const [brightnessSignature] = await signatures(brightness);
    check(brightnessSignature, {
        label: 'float ApplyBrightness(float amount)',
        summary: 'Include brightness uses *literal* [tint].',
        parameter: 'Brightness input amount.',
        returns: 'Adjusted brightness.'
    });
    const includeHover = await hover(brightness);
    assert.match(includeHover, /float ApplyBrightness\(float amount\)/);
    assert.match(includeHover, /Include brightness uses/);
    assert.match(includeHover, /literal.*tint/);
    assert.doesNotMatch(includeHover, /\*literal\* \[tint\]/, 'Plain-text prose must not become Markdown formatting');

    const overloads = await signatures('Calibrate(0.6)');
    assert.equal(overloads.length, 2);
    check(overloads.find(item => item.label.startsWith('float ')), {
        label: 'float Calibrate(float scalarValue)',
        summary: 'Scalar overload calibrates contrast.',
        parameter: 'Contrast scalar input.',
        returns: 'Calibrated scalar.'
    });
    check(overloads.find(item => item.label.startsWith('float2 ')), {
        label: 'float2 Calibrate(float2 vectorValue)',
        summary: 'Vector overload calibrates channels.',
        parameter: 'Contrast channel inputs.',
        returns: 'Calibrated channels.'
    });

    for (const [pass, argument, verb, other] of [
        ['First', '0.8', 'offsets', 'Second'], ['Second', '0.9', 'scales', 'First']
    ]) {
        const call = 'PassHelper(' + argument + ')';
        const location = await definition(call);
        assert.equal(realpathSync(location.uri.fsPath), realpathSync(doc.uri.fsPath));
        const localSignatures = await signatures(call);
        assert.equal(localSignatures.length, 1);
        check(localSignatures[0], {
            label: 'float PassHelper(float localValue)',
            summary: pass + ' pass helper ' + verb + ' brightness.',
            parameter: pass + ' pass input.',
            returns: pass + ' pass output.'
        });
        const hoverText = await hover(call);
        assert.match(hoverText, /float PassHelper\(float localValue\)/);
        assert.ok(hoverText.includes(pass + ' pass helper'));
        assert.ok(!hoverText.includes(other + ' pass helper'));
    }
    const feature = 'FeatureHelper(0.3)';
    const caret = position(feature, 1);
    editor.selection = new vscode.Selection(caret, caret);
    const selectVariant = choice => vscode.commands.executeCommand('unityShaderAda.selectVariant', choice);
    assert.equal(await selectVariant({mode: 'default'}), true);
    const defaults = await signatures(feature);
    assert.equal(defaults.length, 1);
    assert.match(defaults[0].documentation, /Default branch returns the input/);
    assert.match(await hover(feature), /Default branch returns the input/);

    const groupId = JSON.stringify(['multi_compile_local', ['DOCUMENTED_FEATURE'], true]);
    assert.equal(await selectVariant({groupId, keyword: 'DOCUMENTED_FEATURE'}), true);
    const enabled = await signatures(feature);
    assert.equal(enabled.length, 1);
    assert.match(enabled[0].documentation, /Feature-on branch adds a bias/);
    assert.match(await hover(feature), /Feature\\?-on branch adds a bias/);
    console.log('ADA_CHECK HLSL documentation hover, plaintext signature fields, overload metadata and Pass isolation');
};
