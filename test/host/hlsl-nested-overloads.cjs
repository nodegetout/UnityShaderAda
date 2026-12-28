const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {basename} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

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

async function waitForSignature(doc, position) {
    for (let attempt = 0; attempt < 30; attempt++) {
        try {
            if (await signature(doc, position)) return;
        } catch (error) {
            if (!(error instanceof vscode.CancellationError) && error?.name !== 'Canceled' &&
                error?.message !== 'Canceled: Canceled') throw error;
        }
        await delay(100);
    }
    assert.fail('Signature provider did not start for ' + doc.fileName);
}

async function assertSignature(doc, position, family, active, parameter) {
    const result = await signature(doc, position);
    assert.deepEqual(result?.signatures.map(item => item.label).sort(), [...family].sort());
    assert.equal(result.activeParameter, parameter);
    assert.equal(result.signatures[result.activeSignature]?.label, active);
}

async function definitionKeys(source) {
    const locations = await invoke('vscode.executeDefinitionProvider', source) ?? [];
    return locations.map(location => locationKey(location.targetUri ?? location.uri,
        location.targetSelectionRange ?? location.range));
}

async function hoverContents(source) {
    const hovers = await invoke('vscode.executeHoverProvider', source) ?? [];
    return hovers.flatMap(hover => hover.contents.map(item => typeof item === 'string' ? item : item.value));
}

async function assertHover(source, expected) {
    const text = await hoverContents(source);
    assert.ok(text.some(item => item.includes(expected)), 'Expected ' + expected + ', got ' + JSON.stringify(text));
}

async function referenceKeys(source) {
    const locations = await invoke('vscode.executeReferenceProvider', source) ?? [];
    return locations.map(location => locationKey(location.uri, location.range)).sort();
}

async function assertRename(source, expected, replacement) {
    const edit = await invoke('vscode.executeDocumentRenameProvider', source, replacement);
    assert.ok(edit, 'Expected workspace edit');
    const actual = edit.entries().flatMap(([uri, edits]) => edits.map(change => {
        assert.equal(change.newText, replacement);
        return locationKey(uri, change.range);
    }));
    assert.deepEqual(actual.sort(), expected);
}

async function assertRenameRejected(source) {
    try {
        const edit = await invoke('vscode.executeDocumentRenameProvider', source, 'UnsafeNestedRename');
        assert.ok(!edit?.size, 'Ambiguous call would rename a guessed overload');
    } catch (error) {
        if (error?.code === 'ERR_ASSERTION' || !/\b(?:unambiguous|ambiguous|renam(?:e|ed)|symbol)\b/i.test(error?.message ?? ''))
            throw error;
    }
}

function useFixture(open, verify) {
    const originals = [];
    return {
        async open(name) {
            const doc = await open(name);
            originals.push([doc, doc.version, doc.getText()]);
            return doc;
        },
        async assertUnchanged() {
            for (const [doc, version, source] of originals) {
                await verify(basename(doc.fileName) + ' unchanged', async () => {
                    assert.equal(doc.version, version);
                    assert.equal(doc.isDirty, false);
                    assert.equal(doc.getText(), source);
                    assert.equal(readFileSync(doc.uri.fsPath, 'utf8'), source);
                });
            }
        }
    };
}

const labels = {
    scalar: 'float Select(float scalarValue)',
    vector: 'float Select(float3 vectorValue)',
    struct: 'float Select(NestedPayload payloadValue)',
    makeScalar: 'float Make(float scalarValue)',
    makeVector: 'float3 Make(float3 vectorValue)',
    relay: 'float3 Relay(float3 vectorValue)',
    wrap: 'NestedPayload Wrap(float scalarValue)'
};
const selectFamily = [labels.scalar, labels.vector, labels.struct];
const makeFamily = [labels.makeScalar, labels.makeVector];

const probes = [
    ['nested-scalar', [
        ['scalar', 'Select', 'Nested::Select(Nested::Make(2.0f))', selectFamily],
        ['makeScalar', 'Make', 'Nested::Make(2.0f)', makeFamily]
    ]],
    ['nested-vector', [
        ['vector', 'Select', 'Nested::Select(Nested::Relay(Nested::Make(float3(1.0f, 2.0f, 3.0f))))', selectFamily],
        ['relay', 'Relay', 'Nested::Relay(Nested::Make(float3(1.0f, 2.0f, 3.0f)))', [labels.relay]],
        ['makeVector', 'Make', 'Nested::Make(float3(1.0f, 2.0f, 3.0f))', makeFamily]
    ]],
    ['nested-struct', [
        ['struct', 'Select', 'Nested::Select(Nested::Wrap(Nested::Make(3.0f)))', selectFamily],
        ['wrap', 'Wrap', 'Nested::Wrap(Nested::Make(3.0f))', [labels.wrap]],
        ['makeScalar', 'Make', 'Nested::Make(3.0f)', makeFamily]
    ]],
    ['nested-field', [
        ['wrap', 'Wrap', 'Nested::Wrap(Nested::Make(3.0f))', [labels.wrap]],
        ['makeScalar', 'Make', 'Nested::Make(3.0f)', makeFamily]
    ]]
];

function markedLine(doc, marker) {
    return doc.lineAt(site(doc, '// ' + marker, marker).range.start.line).text;
}

async function checkPositive(fixture, verify) {
    const [shader, compute, header] = await Promise.all(
        ['NestedOverloads.shader', 'NestedOverloads.compute', 'NestedOverloads.hlsl'].map(fixture.open));
    const functions = new Map(Object.entries(labels).map(([key, label]) => {
        const name = label.match(/\b(\w+)\(/)[1];
        return [key, {declaration: site(header, label, name), uses: [], name}];
    }));

    for (const doc of [shader, compute]) {
        await vscode.window.showTextDocument(doc);
        const name = basename(doc.fileName);
        const control = site(doc, 'Nested::Make(2.0f)', '(').range.end;
        await waitForSignature(doc, control);
        for (const [marker, levels] of probes) {
            const line = markedLine(doc, marker);
            for (const [index, [key, token, expression, family]] of levels.entries()) {
                const {declaration, uses} = functions.get(key);
                const call = site(doc, line, expression).range;
                const opening = call.start.translate(0, expression.indexOf('(') + 1);
                const closing = call.end.translate(0, -1);
                const use = site(doc, line, token);
                uses.push(use);
                const prefix = name + ' ' + marker + ' ' + expression;
                await verify(prefix + ' signature at opening', () =>
                    assertSignature(doc, opening, family, labels[key], 0));
                const next = levels[index + 1];
                if (next) {
                    const afterInner = site(doc, line, next[2]).range.end;
                    assert.ok(afterInner.isEqual(closing), 'Probe must put the caret immediately after its inner call');
                    await verify(prefix + ' signature after closing nested call', () =>
                        assertSignature(doc, afterInner, family, labels[key], 0));
                } else {
                    await verify(prefix + ' signature at closing', () =>
                        assertSignature(doc, closing, family, labels[key], 0));
                }
                await verify(prefix + ' hover', () => assertHover(use, labels[key]));
                await verify(prefix + ' definition', async () => assert.deepEqual(await definitionKeys(use), [siteKey(declaration)]));
            }
        }
        const field = site(doc, markedLine(doc, 'nested-field'), 'tone');
        await verify(name + ' returned field hover', () => assertHover(field, 'float tone'));
        await verify(name + ' returned field definition', async () =>
            assert.deepEqual(await definitionKeys(field), [siteKey(site(header, 'float tone;', 'tone'))]));
    }

    for (const [key, {declaration, uses, name}] of functions) {
        const origin = uses.find(use => use.doc === compute);
        assert.ok(origin, 'Expected a Compute call as the reference and rename source for ' + key);
        const expected = [declaration, ...uses].map(siteKey).sort();
        const replacement = name + key[0].toUpperCase() + key.slice(1);
        await verify(key + ' overload-specific references', async () =>
            assert.deepEqual(await referenceKeys(origin), expected));
        await verify(key + ' overload-specific rename', () => assertRename(origin, expected, replacement));
    }
}

const ambiguousCode = 'hlsl-ambiguous-overload';
const overloadCodes = new Set([ambiguousCode, 'hlsl-no-matching-overload']);

async function assertOverloadDiagnostics(doc, target) {
    const expected = [[ambiguousCode, siteKey(target), vscode.DiagnosticSeverity.Error]];
    const deadline = Date.now() + 6000;
    let actual;
    do {
        actual = vscode.languages.getDiagnostics(doc.uri).filter(issue => overloadCodes.has(issue.code))
            .map(issue => [issue.code, locationKey(doc.uri, issue.range), issue.severity]);
        if (JSON.stringify(actual) === JSON.stringify(expected)) break;
        await delay(75);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected);
}

async function checkAmbiguous(fixture, verify) {
    const header = await fixture.open('NestedOverloads.hlsl');
    for (const type of ['shader', 'compute']) {
        for (const [file, expression, ambiguous, dependent] of [
            ['AmbiguousInner', 'Nested::Select(Nested::Cross(2.0f, 3.0f))', 'Cross', 'Select'],
            ['AmbiguousOuter', 'Nested::Choose(Nested::Make(2.0f), Nested::Make(3.0f))', 'Choose']
        ]) {
            const name = file + '.' + type;
            const doc = await fixture.open(name);
            await vscode.window.showTextDocument(doc);
            const control = site(doc, 'Nested::Make(float3(1.0f, 2.0f, 3.0f))', '(').range.end;
            await waitForSignature(doc, control);
            const target = site(doc, expression, ambiguous);
            if (type === 'shader') {
                assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget', {graphicsApi: 'metal'}, {
                    uri: doc.uri.toString(), position: target.range.start, version: doc.version
                }), true);
            }
            await verify(name + ' diagnostic at ' + ambiguous, () => assertOverloadDiagnostics(doc, target));
            for (const token of dependent ? [ambiguous, dependent] : [ambiguous]) {
                const use = site(doc, expression, token);
                await verify(name + ' ' + token + ' has no guessed definition', async () =>
                    assert.deepEqual(await definitionKeys(use), []));
                await verify(name + ' ' + token + ' has no guessed hover', async () =>
                    assert.deepEqual(await hoverContents(use), []));
                await verify(name + ' ' + token + ' has no guessed references', async () =>
                    assert.deepEqual(await referenceKeys(use), []));
                await verify(name + ' ' + token + ' rejects rename', () => assertRenameRejected(use));
            }
            if (dependent) {
                const call = site(doc, expression, expression).range;
                await verify(name + ' outer signature after closing the ambiguous inner call', async () => {
                    const result = await signature(doc, call.end.translate(0, -1));
                    assert.equal(result, undefined);
                });
            } else {
                for (const value of ['2.0f', '3.0f']) {
                    const make = site(doc, expression, 'Make(' + value + ')');
                    await verify(name + ' inner Make(' + value + ') definition', async () =>
                        assert.deepEqual(await definitionKeys(make), [siteKey(site(header, labels.makeScalar, 'Make'))]));
                }
            }
        }
    }
}

async function checkMacros(fixture, verify) {
    const [shader, compute, header] = await Promise.all(
        ['NestedOverloads.shader', 'NestedOverloads.compute', 'NestedOverloads.hlsl'].map(fixture.open));
    for (const [key, expression] of [
        ['makeScalar', 'Make(PROBE_NUMBER)'],
        ['makeVector', 'Make(PROBE_CAST(MacroVector, PROBE_VECTOR))']
    ]) {
        const declaration = site(header, labels[key], 'Make');
        const uses = [shader, compute].map(doc => site(doc, expression, 'Make'));
        const extra = key === 'makeScalar' ? [shader, compute].flatMap(doc =>
            ['nested-struct', 'nested-field'].map(marker => site(doc, markedLine(doc, marker), 'Make'))) : [];
        const expected = [declaration, ...uses, ...extra].map(siteKey).sort();
        for (const source of uses) {
            await vscode.window.showTextDocument(source.doc);
            const position = site(source.doc, expression, expression).range.end.translate(0, -1);
            await waitForSignature(source.doc, position);
            await verify(basename(source.doc.fileName) + ' ' + key + ' signature', () =>
                assertSignature(source.doc, position, makeFamily, labels[key], 0));
            await verify(basename(source.doc.fileName) + ' ' + key + ' hover and F12', async () => {
                await assertHover(source, labels[key]);
                assert.deepEqual(await definitionKeys(source), [siteKey(declaration)]);
            });
        }
        await verify(key + ' references and rename', async () => {
            assert.deepEqual(await referenceKeys(uses[1]), expected);
            await assertRename(uses[1], expected, key + 'NewName');
        });
    }
    const doc = await fixture.open('Variadic.compute');
    await vscode.window.showTextDocument(doc);
    await verify('only the active ellipsis receives a diagnostic', async () => {
        const expected = [siteKey(site(doc, '#define INVALID(first, ...)', '...'))];
        let actual = [];
        const deadline = Date.now() + 6000;
        do {
            actual = vscode.languages.getDiagnostics(doc.uri).filter(issue => issue.code === 'hlsl-variadic-macro')
                .map(issue => locationKey(doc.uri, issue.range));
            if (JSON.stringify(actual) === JSON.stringify(expected)) break;
            await delay(75);
        } while (Date.now() < deadline);
        assert.deepEqual(actual, expected);
    });
}

async function checkPrecision(fixture, verify, unified) {
    const full = 'float Pick(float fullPrecision)';
    const reduced = 'min16float Pick(min16float reducedPrecision)';
    for (const file of ['PrecisionCG.shader', 'PrecisionHLSL.shader', 'Precision.compute']) {
        const doc = await fixture.open(file);
        await vscode.window.showTextDocument(doc);
        const call = 'Pick((half)1)';
        const use = site(doc, call, 'Pick');
        assert.equal(await vscode.commands.executeCommand('unityShaderAda.selectVariantTarget',
            {graphicsApi: 'metal', platformClass: 'desktop'}, {
                uri: doc.uri.toString(), position: use.range.start, version: doc.version
            }), true);
        const position = site(doc, call, call).range.end.translate(0, -1);
        const label = unified && file === 'PrecisionCG.shader' ? reduced : full;
        await waitForSignature(doc, position);
        await verify(file + ' precision signature, hover and F12', async () => {
            await assertSignature(doc, position, [full, reduced], label, 0);
            await assertHover(use, label);
            assert.deepEqual(await definitionKeys(use), [siteKey(site(doc, label, 'Pick'))]);
        });
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    const extension = vscode.extensions.getExtension('nodegetout.unity-shader-ada');
    await extension.activate();
    const phase = process.env.ADA_NESTED_OVERLOAD_CASE;
    assert.ok(['positive', 'ambiguous', 'macros', 'precision-default', 'precision-unified'].includes(phase), phase);
    console.log('Testing UnityShaderAda ' + extension.packageJSON.version + ' with ' + phase + ' nested calls');

    const failures = [];
    async function verify(label, check) {
        try {
            await check();
        } catch (error) {
            failures.push(label);
            console.error('ADA_CHECK failed: ' + label, error);
        }
    }
    const fixture = useFixture(open, verify);
    if (phase.startsWith('precision-')) await checkPrecision(fixture, verify, phase === 'precision-unified');
    else await ({positive: checkPositive, ambiguous: checkAmbiguous, macros: checkMacros}[phase])(fixture, verify);
    await fixture.assertUnchanged();
    assert.deepEqual(failures, [], 'UnityShaderAda failed the ' + phase + ' nested overload regression');
    console.log('ADA_CHECK ShaderLab and Compute ' + phase + ' nested overloads');
};
