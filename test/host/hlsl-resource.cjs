const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const resource = 'hlsl-resource-arguments';
const index = 'hlsl-invalid-index';
const member = 'hlsl-unknown-member';
const codes = new Set([resource, index, member, 'hlsl-invalid-swizzle']);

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

async function expectSignature(doc, anchor, positionToken, argument, expectedLabel, parameterCount) {
    const caret = tokenRange(doc, anchor, positionToken).start;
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

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', name));
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    const controls = await open('ResourceControls.compute');
    await vscode.window.showTextDocument(controls);
    await replaceCompletion(controls, 'WriteData[id.x].tone', 'tone', ['tone', 'lanes'], ['Sample', 'Load'], 2);
    await replaceCompletion(controls, 'TypedTexture.Load(int3(0, 0, 0)).y', 'y', ['x', 'y', 'r', 'g'], ['z', 'w']);
    await expectSignature(controls, 'TypedTexture.Load(int3(0, 0, 0))', 'int3',
        0, /^float2\s+Load\(/, 1);
    await complete(controls, tokenRange(controls, 'ReadData.ProbeMissing', 'ProbeMissing').start, [], ['Sample', 'Load']);

    const sample = await open('SampleExact.shader');
    const sampleOffset = await open('SampleOffset.shader');
    const load = await open('LoadExact.shader');
    const loadOffset = await open('LoadOffset.shader');
    const structured = await open('StructuredField.shader');
    const structuredSwizzle = await open('StructuredFieldSwizzle.shader');
    const writable = await open('ComputeRWWriteRead.compute');
    for (const [doc, anchor, token] of [
        [sample, 'ProbeTexture.Sample(', 'Sample'],
        [load, 'ProbeTexture.Load(', 'Load']
    ]) {
        await vscode.window.showTextDocument(doc);
        await replaceCompletion(doc, anchor, token, ['Sample', 'Load'], [], 2);
    }
    await vscode.window.showTextDocument(sample);
    const sampling = 'ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25))';
    await expectSignature(sample, sampling, 'sampler_ProbeTexture', 0, /^float4\s+Sample\(/, 2);
    await expectSignature(sample, sampling, 'float2(0.25, 0.25)', 1, /^float4\s+Sample\(/, 2);
    await replaceCompletion(sample, sampling + '.r', 'r', ['x', 'y', 'z', 'w', 'r', 'g', 'b', 'a']);
    await vscode.window.showTextDocument(sampleOffset);
    await expectSignature(sampleOffset,
        'ProbeTexture.Sample(sampler_ProbeTexture, float2(0.25, 0.25), int2(1, 0))',
        'int2(1, 0)', 2, /^float4\s+Sample\(/, 3);

    await vscode.window.showTextDocument(loadOffset);
    await expectSignature(loadOffset, 'ProbeTexture.Load(int3(0, 0, 0), int2(1, 0))',
        'int2(1, 0)', 1, /^float4\s+Load\(/, 2);
    await replaceCompletion(loadOffset, ').r * 255; // PROBE', 'r', ['x', 'y', 'z', 'w']);

    await vscode.window.showTextDocument(structured);
    await expectSignature(structured, 'ProbeBuffer[1].tone', '1', 0, /^ProbePayload operator\[\]\(uint index\)$/, 1);
    await replaceCompletion(structured, 'ProbeBuffer[1].tone', 'tone', ['tone', 'lanes'], ['Sample', 'Load'], 2);
    await vscode.window.showTextDocument(structuredSwizzle);
    await replaceCompletion(structuredSwizzle, 'lanes.y; // PROBE', 'y', ['x', 'y', 'z'], ['w']);
    await vscode.window.showTextDocument(writable);
    await expectSignature(writable, '(uint)ProbeWrite[0].tone', '0', 0, /^ProbePayload operator\[\]\(uint index\)$/, 1);
    await replaceCompletion(writable, '(uint)ProbeWrite[0].tone', 'tone', ['tone', 'lanes'], ['Sample', 'Load'], 2);

    const positiveNames = [
        'SampleVectorTruncation.shader', 'SampleScalarBroadcast.shader', 'SampleIntegerCoordinates.shader',
        'SampleOffsetTruncation.shader', 'SampleOffsetBroadcast.shader', 'LoadVectorTruncation.shader',
        'LoadScalarBroadcast.shader', 'LoadFloatingCoordinates.shader', 'StructuredFloatIndex.shader',
        'SampleFloat1Coordinates.shader', 'SampleClamp.shader', 'SampleClampVector.shader', 'SampleStatus.shader',
        'LoadInt1Coordinates.shader', 'LoadStatus.shader', 'LoadReturnAlpha.shader',
        'ComputeLoad.compute', 'ComputeStructuredField.compute', 'ComputeRWStructWriteRead.compute'
    ];
    const clean = [sample, sampleOffset, load, loadOffset, structured, structuredSwizzle, writable,
        ...await Promise.all(positiveNames.map(open))];
    const negatives = [
        ['BadSampleArity.shader', resource, 'ProbeTexture.Sample(sampler_ProbeTexture)', 'ProbeTexture.Sample(sampler_ProbeTexture)'],
        ['BadSampleSampler.shader', resource, 'Sample(ProbeComparisonSampler,', 'ProbeComparisonSampler'],
        ['BadSampleNumericSampler.shader', resource, 'Sample(1.0,', '1.0'],
        ['BadSampleOffsets.shader', resource, ', ProbeBuffer[0])', 'ProbeBuffer[0]'],
        ['BadSampleStatusLiteral.shader', resource, ', 0.0, 0u)', '0u'],
        ['BadSampleSwizzle.shader', 'hlsl-invalid-swizzle', ').q * 255; // PROBE', 'q'],
        ['BadLoadArity.shader', resource, 'ProbeTexture.Load()', 'ProbeTexture.Load()'],
        ['BadLoadCoordinates.shader', resource, 'Load(int2(1, 0))', 'int2(1, 0)'],
        ['BadLoadOffsets.shader', resource, ', ProbeBuffer[0])', 'ProbeBuffer[0]'],
        ['BadLoadStatusLiteral.shader', resource, ', int2(0, 0), 0u)', '0u'],
        ['BadLoadSwizzle.shader', 'hlsl-invalid-swizzle', ').q * 255; // PROBE', 'q'],
        ['StructuredVectorIndex.shader', index, 'ProbeBuffer[int2(0, 1)]', 'int2(0, 1)'],
        ['StructuredUnknownField.shader', member, 'ProbeBuffer[1].unknownTone', 'unknownTone'],
        ['ComputeRWUnknownField.compute', member, 'ProbeWrite[0].unknownTone', 'unknownTone'],
        ['ComputeRWVectorIndex.compute', index, 'ProbeWrite[int2(0, 1)]', 'int2(0, 1)'],
    ];
    const bad = await Promise.all(negatives.map(async ([name, ...expected]) => [await open(name), expected]));
    const header = await open('ResourceTypes.hlsl');
    const originals = [...clean, ...bad.map(([doc]) => doc), controls, header]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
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
    console.log('ADA_CHECK HLSL Texture2D signatures and typed results, buffer members, and resource diagnostics');
};
