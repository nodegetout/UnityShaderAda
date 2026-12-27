const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {basename} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const probes = [
    ['Exact', 'v', 'vector'],
    ['Arithmetic', 'v + float3(1, 2, 3)', 'vector'],
    ['Ternary', 'false ? v : 7.0', 'vector'],
    ['ScalarIndex', 'v[1]', 'scalar'],
    ['ArrayIndex', 'values[1]', 'vector'],
    ['StructIndex', 'samples[1].lanes', 'vector']
];

function site(doc, anchor, token) {
    const source = doc.getText();
    const start = source.indexOf(anchor);
    assert.ok(start >= 0, anchor);
    assert.equal(source.indexOf(anchor, start + 1), -1, 'Ambiguous anchor: ' + anchor);
    const relative = anchor.indexOf(token);
    assert.ok(relative >= 0, token);
    const offset = start + relative;
    return {doc, range: new vscode.Range(doc.positionAt(offset), doc.positionAt(offset + token.length))};
}

function locationKey(uri, range) {
    return JSON.stringify([uri.fsPath, range.start.line + 1, range.start.character + 1,
        range.end.line + 1, range.end.character + 1]);
}

const siteKey = ({doc, range}) => locationKey(doc.uri, range);
const invoke = (provider, {doc, range}, ...args) =>
    vscode.commands.executeCommand(provider, doc.uri, range.start.translate(0, 1), ...args);
const signature = (doc, position) =>
    vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', doc.uri, position);

async function assertDefinition(source, target) {
    const locations = await invoke('vscode.executeDefinitionProvider', source) ?? [];
    assert.deepEqual(locations.map(location => locationKey(location.targetUri ?? location.uri,
        location.targetSelectionRange ?? location.range)), [siteKey(target)]);
}

async function assertHover(source, expected) {
    const hovers = await invoke('vscode.executeHoverProvider', source) ?? [];
    const text = hovers.flatMap(hover => hover.contents.map(item => typeof item === 'string' ? item : item.value));
    assert.ok(text.some(item => item.includes(expected)), 'Expected ' + expected + ', got ' + JSON.stringify(text));
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const docs = await Promise.all(['ExpressionAcceptance.shader', 'ExpressionAcceptance.compute',
        'ReturnTypes.hlsl', 'ExpressionTypes.hlsl'].map(open));
    const [shader, compute, returns, expressionTypes] = docs;
    const originals = docs.map(doc => doc.getText());
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    console.log('Testing UnityShaderAda ' + extension.packageJSON.version);

    const overloads = {
        scalar: {label: 'ScalarPayload Build(float scalarValue)', field: 'scalarTone', type: 'float', uses: [
            site(returns, 'return Build(vectorValue.x);', 'Build'),
            site(returns, 'return Build(scalarValue);', 'Build'),
            site(returns, 'return Scope::Build(vectorValue.y + 30);', 'Build')
        ], replacement: 'BuildScalar'},
        vector: {label: 'VectorPayload Build(float2 vectorValue)', field: 'vectorTone', type: 'float2', uses: [
            site(returns, 'return Build(vectorValue);', 'Build')
        ], replacement: 'BuildVector'}
    };
    const signatures = Object.values(overloads).map(overload => overload.label).sort();
    const lanes = site(expressionTypes, 'float2 lanes;', 'lanes');
    const failures = [];
    async function verify(label, check) {
        try {
            await check();
        } catch (error) {
            failures.push(label);
            console.error('ADA_CHECK failed: ' + label, error);
        }
    }

    for (const doc of [shader, compute]) {
        await vscode.window.showTextDocument(doc);
        const file = basename(doc.fileName);
        const control = site(doc, 'Scope::Build(v).vectorTone', 'Build').range.end.translate(0, 1);
        let ready;
        for (let attempt = 0; attempt < 30 && !ready; attempt++) {
            try {
                ready = await signature(doc, control);
            } catch (error) {
                if (!(error instanceof vscode.CancellationError) && error?.name !== 'Canceled') throw error;
            }
            if (!ready) await delay(100);
        }
        assert.ok(ready, 'Signature provider did not start for ' + file);

        for (const [name, argument, kind] of probes) {
            const overload = overloads[kind];
            const declaration = site(returns, overload.label, 'Build');
            const fieldDefinition = site(returns, overload.type + ' ' + overload.field, overload.field);
            const anchor = 'probe' + name + ' = Scope::Build(' + argument + ').' + overload.field;
            const call = site(doc, anchor, 'Build');
            const field = site(doc, anchor, overload.field);
            const argumentRange = site(doc, anchor, '(' + argument + ')').range;
            const prefix = file + ' ' + argument + ' ';
            overload.uses.push(call);

            for (const [label, position] of [['argument start', argumentRange.start.translate(0, 1)],
                ['argument end', argumentRange.end.translate(0, -1)]]) {
                await verify(prefix + label + ' signature', async () => {
                    const result = await signature(doc, position);
                    assert.deepEqual(result?.signatures.map(item => item.label).sort(), signatures);
                    assert.equal(result.activeParameter, 0);
                    assert.equal(result.signatures[result.activeSignature]?.label, overload.label);
                });
            }
            await verify(prefix + 'call hover', () => assertHover(call, overload.label));
            await verify(prefix + 'call definition', () => assertDefinition(call, declaration));
            await verify(prefix + 'field hover', () => assertHover(field, overload.type + ' ' + overload.field));
            await verify(prefix + 'field definition', () => assertDefinition(field, fieldDefinition));

            if (name === 'StructIndex') {
                const member = site(doc, anchor, 'lanes');
                await verify(prefix + 'argument member hover', () => assertHover(member, 'float2 lanes'));
                await verify(prefix + 'argument member definition', () => assertDefinition(member, lanes));
            }
        }
    }

    for (const [kind, {label, uses, replacement}] of Object.entries(overloads)) {
        const declaration = site(returns, label, 'Build');
        const origin = uses.find(use => use.doc === compute &&
            compute.lineAt(use.range.start.line).text.includes(kind === 'scalar' ? 'probeScalarIndex' : 'probeArithmetic'));
        assert.ok(origin, 'Use a compound call as the ' + kind + ' rename and reference origin');
        const expectedSites = [declaration, ...uses].map(siteKey).sort();
        await verify(kind + ' cross-file references', async () => {
            const locations = await invoke('vscode.executeReferenceProvider', origin) ?? [];
            assert.deepEqual(locations.map(location => locationKey(location.uri, location.range)).sort(), expectedSites);
        });
        await verify(kind + ' cross-file rename', async () => {
            const edit = await invoke('vscode.executeDocumentRenameProvider', origin, replacement);
            assert.ok(edit, 'Expected workspace edit');
            const actual = edit.entries().flatMap(([uri, edits]) => edits.map(change => {
                assert.equal(change.newText, replacement);
                return locationKey(uri, change.range);
            }));
            assert.deepEqual(actual.sort(), expectedSites);
        });
    }

    assert.deepEqual(docs.map(doc => doc.getText()), originals);
    assert.deepEqual(docs.map(doc => readFileSync(doc.uri.fsPath, 'utf8')), originals);
    assert.deepEqual(failures, [], 'UnityShaderAda failed the compound overload regression');
    console.log('ADA_CHECK ShaderLab and Compute compound argument signatures, hover, definitions, references, and rename');
};
