const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const resource = 'hlsl-resource-arguments';
const swizzle = 'hlsl-invalid-swizzle';
const codes = new Set([resource, swizzle]);

function tokenRange(doc, anchor, token) {
    const text = doc.getText();
    const base = text.indexOf(anchor);
    assert.ok(base >= 0, anchor);
    assert.equal(text.indexOf(anchor, base + anchor.length), -1, 'Ambiguous anchor: ' + anchor);
    const suffix = /^[A-Za-z_]\w*$/.test(token)
        ? anchor.search(new RegExp('\\b' + token + '\\b'))
        : anchor.indexOf(token);
    assert.ok(suffix >= 0, token);
    const start = base + suffix;
    return new vscode.Range(doc.positionAt(start), doc.positionAt(start + token.length));
}

const key = (code, range) => [code, range.start.line, range.start.character, range.end.line, range.end.character].join(':');

async function expectDiagnostics(doc, cases) {
    const expected = cases.map(([code, anchor, token]) => key(code, tokenRange(doc, anchor, token))).sort();
    const deadline = Date.now() + 9000;
    let actual;
    do {
        actual = vscode.languages.getDiagnostics(doc.uri).filter(issue => codes.has(issue.code))
            .map(issue => key(issue.code, issue.range)).sort();
        if (JSON.stringify(actual) === JSON.stringify(expected)) break;
        await delay(80);
    } while (Date.now() < deadline);
    assert.deepEqual(actual, expected, doc.fileName);
}

function label(item) {
    return typeof item.label === 'string' ? item.label : item.label.label;
}

async function complete(doc, caret, expected, excluded = []) {
    const deadline = Date.now() + 8000;
    let result;
    do {
        try {
            result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, caret);
            const names = new Set(result?.items.map(label));
            if (expected.every(name => names.has(name)) && excluded.every(name => !names.has(name))) break;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled) throw error;
        }
        await delay(90);
    } while (Date.now() < deadline);
    const names = result?.items.map(label) ?? [];
    for (const name of expected) assert.ok(names.includes(name), doc.fileName + ' needs completion for ' + name);
    for (const name of excluded) assert.ok(!names.includes(name), doc.fileName + ' unexpectedly completed ' + name);
    return result.items;
}

async function expectSignature(doc, anchor, positionToken, argument, expectedLabel, parameterCount, editedOffset) {
    const caret = editedOffset === undefined ? tokenRange(doc, anchor, positionToken).start : doc.positionAt(editedOffset);
    const deadline = Date.now() + 8000;
    let result;
    let signature;
    do {
        try {
            result = await vscode.commands.executeCommand('vscode.executeSignatureHelpProvider', doc.uri, caret);
            signature = result?.signatures[result.activeSignature];
            if (result?.activeParameter === argument && expectedLabel.test(signature?.label ?? '') &&
                signature?.parameters.length === parameterCount) break;
        } catch (error) {
            const canceled = error instanceof vscode.CancellationError || error?.name === 'Canceled' ||
                error?.message === 'Canceled: Canceled';
            if (!canceled) throw error;
        }
        await delay(100);
    } while (Date.now() < deadline);
    assert.equal(result?.activeParameter, argument, anchor + ': ' + JSON.stringify(result));
    assert.match(signature?.label ?? '', expectedLabel);
    assert.equal(signature.parameters.length, parameterCount);
    return signature;
}

async function replaceCompletion(doc, anchor, token, expected, excluded = [], within = 0) {
    const range = tokenRange(doc, anchor, token);
    const unprefixed = await complete(doc, range.start, expected, excluded);
    const items = within === 0 ? unprefixed
        : await complete(doc, range.start.translate(0, within), [token], excluded);
    const selected = items.find(item => label(item) === token);
    const replacement = selected?.range instanceof vscode.Range ? selected.range : selected?.range?.replacing;
    assert.ok(replacement?.isEqual(range), 'Replace complete terminal token in ' + anchor);
}

function parameterText(signature, position) {
    const label = signature.parameters[position].label;
    return typeof label === 'string' ? label : signature.label.slice(...label);
}

async function checkPartial(editor, anchor, tail, argument, label, count) {
    const doc = editor.document;
    const range = tokenRange(doc, anchor, tail);
    const before = doc.getText();
    assert.equal(await editor.edit(builder => builder.delete(range)), true);
    try {
        const offset = doc.offsetAt(range.start);
        const prefix = anchor.slice(0, anchor.indexOf(tail));
        assert.ok(prefix.endsWith(', '));
        const signature = await expectSignature(doc, prefix, ', ', argument, label, count, offset);
        assert.ok(signature.parameters[argument]);
    } finally {
        assert.equal(await editor.edit(builder => builder.insert(range.start, tail)), true);
    }
    assert.equal(doc.getText(), before);
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();
    const header = await open('TextureSamplingTypes.hlsl');
    await vscode.window.showTextDocument(header);
    await complete(header, tokenRange(header, 'Texture2DArray<float4> ProbeArray;', 'Texture2DArray').start.translate(0, 9),
        ['Texture2DArray']);

    const level = await open('LevelExact.shader');
    const grad = await open('GradExact.shader');
    const arraySample = await open('ArraySampleExact.shader');
    const arrayLevel = await open('ArrayLevelExact.shader');
    const arrayGrad = await open('ArrayGradExact.shader');
    const arrayLoad = await open('ArrayLoadExact.shader');
    const pair = await open('ArrayTypedPair.shader');
    const bare = await open('ArrayBareFloat4.shader');

    const methods = ['Sample', 'SampleLevel', 'SampleGrad', 'Load'];
    for (const [doc, receiver] of [[level, 'ProbeTexture'], [arrayLevel, 'ProbeArray']]) {
        await vscode.window.showTextDocument(doc);
        const anchor = receiver + '.SampleLevel(';
        await replaceCompletion(doc, anchor, 'SampleLevel', methods, [], 'SampleL'.length);
        const caret = tokenRange(doc, anchor, 'SampleLevel').start.translate(0, 'SampleL'.length);
        await complete(doc, caret, ['SampleLevel'], ['Sample', 'SampleGrad', 'Load']);
    }

    const signatures = [
        [level, 'ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125), 1.0)',
            '1.0', 2, /^float4\s+SampleLevel\(/, 3, ['SamplerState', 'float2', 'float']],
        [grad, 'ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0), float2(0, 0.5))',
            'float2(0, 0.5)', 3, /^float4\s+SampleGrad\(/, 4, ['SamplerState', 'float2', 'float2', 'float2']],
        [arraySample, 'ProbeArray.Sample(sampler_ProbeArray, float3(0.125, 0.125, 1))',
            'float3(0.125, 0.125, 1)', 1, /^float4\s+Sample\(/, 2, ['SamplerState', 'float3']],
        [arrayLevel, 'ProbeArray.SampleLevel(sampler_ProbeArray, float3(0.125, 0.125, 1), 1.0)',
            '1.0', 2, /^float4\s+SampleLevel\(/, 3, ['SamplerState', 'float3', 'float']],
        [arrayGrad, 'ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0.5, 0), float2(0, 0.5))',
            'float2(0, 0.5)', 3, /^float4\s+SampleGrad\(/, 4, ['SamplerState', 'float3', 'float2', 'float2']],
        [arrayLoad, 'ProbeArray.Load(int4(0, 0, 1, 1))',
            'int4(0, 0, 1, 1)', 0, /^float4\s+Load\(/, 1, ['int4']],
        [pair, 'ProbeArrayPair.SampleLevel(sampler_ProbeArrayPair, float3(0.125, 0.125, 1), 1.0)',
            '1.0', 2, /^float2\s+SampleLevel\(/, 3, ['SamplerState', 'float3', 'float']],
        [bare, 'ProbeBareArray.Load(int4(0, 0, 1, 1))',
            'int4(0, 0, 1, 1)', 0, /^float4\s+Load\(/, 1, ['int4']]
    ];
    for (const [doc, anchor, slot, active, labelPattern, count, types] of signatures) {
        await vscode.window.showTextDocument(doc);
        const signature = await expectSignature(doc, anchor, slot, active, labelPattern, count);
        for (const [position, type] of types.entries())
            assert.match(parameterText(signature, position), new RegExp('^' + type + '\\b'), anchor);
    }
    await vscode.window.showTextDocument(pair);
    await replaceCompletion(pair, ').y * 255; // PROBE', 'y', ['x', 'y', 'r', 'g'], ['z', 'w', 'b', 'a']);
    await vscode.window.showTextDocument(bare);
    await replaceCompletion(bare, ').a * 255; // PROBE', 'a', ['x', 'y', 'z', 'w', 'r', 'g', 'b', 'a']);

    const originalGrad = readFileSync(arrayGrad.uri.fsPath);
    const editor = await vscode.window.showTextDocument(arrayGrad);
    const gradAnchor = signatures.find(([doc]) => doc === arrayGrad)[1];
    await checkPartial(editor, gradAnchor, 'float2(0, 0.5))', 3, /^float4\s+SampleGrad\(/, 4);
    assert.equal(await arrayGrad.save(), true);
    assert.deepEqual(readFileSync(arrayGrad.uri.fsPath), originalGrad);

    const optional = [];
    for (const [name, anchor, slot, argument, signature, count, type] of [
        ['ArrayLevelOffset', 'ProbeArray.SampleLevel(sampler_ProbeArray, float3(0.125, 0.125, 1), 0.0, int2(1, 0))',
            'int2(1, 0)', 3, /^float4\s+SampleLevel\(/, 4, 'int2'],
        ['ArrayGradOffset', 'ProbeArray.SampleGrad(sampler_ProbeArray, float3(0.125, 0.125, 1), float2(0, 0), float2(0, 0), int2(1, 0))',
            'int2(1, 0)', 4, /^float4\s+SampleGrad\(/, 5, 'int2'],
        ['ArrayLoadOffset', 'ProbeArray.Load(int4(0, 0, 1, 0), int2(1, 0))',
            'int2(1, 0)', 1, /^float4\s+Load\(/, 2, 'int2']
    ]) {
        const doc = await open(name + '.shader');
        optional.push(doc);
        await vscode.window.showTextDocument(doc);
        const selected = await expectSignature(doc, anchor, slot, argument, signature, count);
        assert.match(parameterText(selected, argument), new RegExp('^' + type + '\\b'));
    }

    const compatible = [
        'LevelOffset', 'LevelBroadcastCoordinates', 'LevelTruncatedCoordinates', 'LevelTruncatedLod', 'LevelStatus',
        'GradOffset', 'GradScalarBroadcast', 'GradTruncatedWidth', 'GradClamp', 'GradStatus',
        'ArraySampleSliceZero', 'ArraySampleOffset', 'ArraySampleBroadcast', 'ArraySampleTruncation',
        'ArraySampleClamp', 'ArraySampleStatus', 'ArrayLevelStatus', 'ArrayGradTruncation',
        'ArrayGradBroadcast', 'ArrayGradClamp', 'ArrayGradStatus', 'ArrayLoadSliceZero', 'ArrayLoadStatus'
    ];
    const clean = [level, grad, arraySample, arrayLevel, arrayGrad, arrayLoad, pair, bare, ...optional,
        ...await Promise.all(compatible.map(name => open(name + '.shader')))];
    const levelArity = 'ProbeTexture.SampleLevel(sampler_ProbeTexture, float2(0.125, 0.125))';
    const gradArity = 'ProbeTexture.SampleGrad(sampler_ProbeTexture, float2(0.125, 0.125), float2(0.5, 0))';
    const negatives = [
        ['BadLevelArity', resource, levelArity, levelArity],
        ['BadLevelStatusLiteral', resource, ', int2(0, 0), 0u)', '0u'],
        ['BadGradArity', resource, gradArity, gradArity],
        ['BadGradWidth', resource, 'float1(0.5), float2(0, 0.5)', 'float1(0.5)'],
        ['BadArraySampleUVWidth', resource, 'Sample(sampler_ProbeArray, float2(0.125, 0.125))', 'float2(0.125, 0.125)'],
        ['BadArrayLevelUVWidth', resource, 'SampleLevel(sampler_ProbeArray, float2(0.125, 0.125), 1.0)', 'float2(0.125, 0.125)'],
        ['BadArrayGradWidth', resource, 'float1(0.5), float2(0, 0.5)', 'float1(0.5)'],
        ['BadArrayGradUVWidth', resource, 'SampleGrad(sampler_ProbeArray, float2(0.125, 0.125),', 'float2(0.125, 0.125)'],
        ['BadArrayLoadWidth', resource, 'Load(int3(0, 0, 1))', 'int3(0, 0, 1)'],
        ['BadArrayTypedPairSwizzle', swizzle, ').z * 255; // PROBE', 'z']
    ];
    const bad = await Promise.all(negatives.map(async ([name, ...expected]) => [await open(name + '.shader'), expected]));
    const originals = [...clean, ...bad.map(([doc]) => doc), header].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    for (const doc of clean) await vscode.window.showTextDocument(doc);
    for (const [doc, expected] of bad) {
        await vscode.window.showTextDocument(doc);
        await expectDiagnostics(doc, [expected]);
    }
    for (const doc of clean) await expectDiagnostics(doc, []);
    for (const [doc, version, bytes] of originals) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), bytes);
    }
    console.log('ADA_CHECK typed HLSL texture array sampling signatures, partial calls, optional arguments, and exact diagnostics');
};
