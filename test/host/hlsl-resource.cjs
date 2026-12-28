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
    await complete(controls, tokenRange(controls, 'ReadData.ProbeMissing', 'ProbeMissing').start,
        ['Load', 'GetDimensions'], ['Sample', 'IncrementCounter', 'DecrementCounter']);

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
    await expectSignature(structured, 'ProbeBuffer[1].tone', '1', 0, /^const ProbePayload& operator\[\]\(uint index\)$/, 1);
    await replaceCompletion(structured, 'ProbeBuffer[1].tone', 'tone', ['tone', 'lanes'], ['Sample', 'Load'], 2);
    await vscode.window.showTextDocument(structuredSwizzle);
    await replaceCompletion(structuredSwizzle, 'lanes.y; // PROBE', 'y', ['x', 'y', 'z'], ['w']);
    await vscode.window.showTextDocument(writable);
    await expectSignature(writable, '(uint)ProbeWrite[0].tone', '0', 0, /^ProbePayload& operator\[\]\(uint index\)$/, 1);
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
    await resourceApi(open);
};

async function resourceApi(open) {
    const clean = [];
    const openClean = async name => {
        const doc = await open(name);
        clean.push(doc);
        await vscode.window.showTextDocument(doc);
        return doc;
    };
    const bias = await openClean('Bias.shader');
    const sample = 'ProbeResource.SampleBias(ProbePointClampSampler, float2(0, 0), 0.5)';
    await replaceCompletion(bias, sample, 'SampleBias', ['SampleBias', 'SampleCmp', 'Gather', 'GetDimensions'], ['Consume'], 7);
    await expectSignature(bias, sample, '0.5', 2, /^float2 SampleBias\(SamplerState sampler, float2 location, float bias\)$/, 3);
    await replaceCompletion(bias, sample + '.y', 'y', ['x', 'y', 'r', 'g'], ['z', 'w']);

    const comparison = await openClean('Cmp.shader');
    const cmp = 'ProbeResource.SampleCmp(ProbeLinearClampCompareSampler, float2(0, 0), 0.5)';
    await expectSignature(comparison, cmp, 'ProbeLinearClampCompareSampler', 0,
        /^float SampleCmp\(SamplerComparisonState sampler, float2 location, float compareValue\)$/, 3);

    const gather = await openClean('CubeGatherStatus.shader');
    const gatherCall = 'ProbeResource.Gather(ProbePointClampSampler, float3(1, 0, 0), status)';
    await replaceCompletion(gather, gatherCall, 'Gather', ['Gather', 'SampleCmp', 'GetDimensions'], ['Load'], 2);
    await replaceCompletion(gather, gatherCall + '.w', 'w', ['x', 'y', 'z', 'w'], []);
    await expectSignature(gather, gatherCall, 'status', 2, /^float4 Gather\(SamplerState sampler, float3 location, out uint status\)$/, 3);

    const volume = await openClean('VolumeLoad.shader');
    const load = 'ProbeResource.Load(int4(0, 0, 0, 0), int3(0, 0, 0))';
    await replaceCompletion(volume, load, 'Load', ['Load', 'SampleBias', 'GetDimensions'], ['SampleCmp', 'Gather'], 2);
    await expectSignature(volume, load, 'int3(0, 0, 0)', 1, /^float2 Load\(int4 location, int3 offset\)$/, 2);

    const dimensions = await openClean('DimsMip.shader');
    const getDimensions = 'ProbeResource.GetDimensions(0, width, height, elements, levels)';
    const mipSignature = /^void GetDimensions\(uint mipLevel, out float width, out float height, out float elements, out float levels\)$/;
    await expectSignature(dimensions, getDimensions, '0', 0, mipSignature, 5);
    await expectSignature(dimensions, getDimensions, 'levels', 4, mipSignature, 5);

    const writable = await openClean('Write2D.compute');
    await complete(writable, tokenRange(writable, 'RWTexture2D<float2> ProbeResource;', 'RWTexture2D').start,
        ['RWTexture2D', 'TextureCube', 'ByteAddressBuffer', 'RWBuffer', 'AppendStructuredBuffer']);
    await expectSignature(writable, 'ProbeResource[id.xy] =', 'id.xy', 0, /^float2 operator\[\]\(uint2 location\)$/, 1);
    await replaceCompletion(writable, 'ProbeResource.Load(id.xy)', 'Load', ['Load', 'GetDimensions'], ['Sample', 'Gather']);
    await replaceCompletion(writable, 'ProbeResource.Load(id.xy).y', 'y', ['x', 'y', 'r', 'g'], ['z', 'w']);

    const typed = await openClean('BufferLoad.compute');
    await expectSignature(typed, 'ProbeResource[0].y', '0', 0, /^float2 operator\[\]\(uint index\)$/, 1);
    const bytes = await openClean('ByteLoad.compute');
    await replaceCompletion(bytes, 'ProbeResource.Load4(0)', 'Load4', ['Load', 'Load2', 'Load3', 'Load4'], ['Store', 'Sample'], 4);
    await expectSignature(bytes, 'ProbeResource.Load4(0)', '0', 0, /^uint4 Load4\(uint address\)$/, 1);
    const consumed = await openClean('Consume.compute');
    await replaceCompletion(consumed, 'ProbeResource.Consume().value', 'value', ['value'], ['x', 'Store'], 3);
    const appended = await openClean('Append.compute');
    await expectSignature(appended, 'ProbeResource.Append(payload)', 'payload', 0, /^void Append\(Payload value\)$/, 1);

    const gatherOffsets = await openClean('GatherFourOffsets.shader');
    const offsets = 'ProbeResource.GatherGreen(ProbePointClampSampler, float3(0, 0, 0), int2(0, 0), int2(1, 0), int2(0, 1), int2(1, 1), status)';
    await replaceCompletion(gatherOffsets, offsets, 'GatherGreen', ['GatherGreen', 'GatherCmpGreen'], ['GetSamplePosition'], 6);
    await expectSignature(gatherOffsets, offsets, 'int2(1, 1)', 5,
        /^float4 GatherGreen\(SamplerState sampler, float3 location, int2 offset1, int2 offset2, int2 offset3, int2 offset4, out uint status\)$/, 7);

    const msArray = await openClean('MsArrayLoad.shader');
    const msLoad = 'ProbeResource.Load(int3(0, 0, 0), 0, int2(0, 0))';
    await replaceCompletion(msArray, msLoad, 'Load', ['Load', 'GetSamplePosition', 'GetDimensions', 'sample'], ['Sample', 'Gather']);
    await expectSignature(msArray, msLoad, 'int2(0, 0)', 2, /^float2 Load\(int3 location, int sampleIndex, int2 offset\)$/, 3);
    await replaceCompletion(msArray, msLoad + '.y', 'y', ['x', 'y', 'r', 'g'], ['z', 'w']);

    const msDims = await openClean('MsArrayDims.shader');
    await expectSignature(msDims, 'ProbeResource.GetDimensions(width, height, elements, samples)', 'samples', 3,
        /^void GetDimensions\(out float width, out float height, out float elements, out float samples\)$/, 4);
    const msPosition = await openClean('MsPosition.shader');
    await expectSignature(msPosition, 'ProbeResource.GetSamplePosition(0)', '0', 0, /^float2 GetSamplePosition\(int sampleIndex\)$/, 1);
    const msSample = await openClean('MsSampleIndex.shader');
    const indexed = 'ProbeResource.sample[0][int2(0, 0)].y';
    await expectSignature(msSample, indexed, 'int2(0, 0)', 0, /^float2 operator\[\]\(uint2 location\)$/, 1);
    await replaceCompletion(msSample, indexed, 'y', ['x', 'y'], ['z', 'w']);

    const line = await openClean('OneDArrayGrad.shader');
    const grad = 'ProbeResource.SampleGrad(ProbePointClampSampler, float2(0.5, 0), 0.25, 0.5)';
    await replaceCompletion(line, grad, 'SampleGrad', ['SampleGrad', 'SampleCmp', 'Load'], ['GatherRed', 'GetSamplePosition'], 0);
    await expectSignature(line, grad, '0.25', 2, /^float2 SampleGrad\(SamplerState sampler, float2 location, float ddx, float ddy\)$/, 4);

    const rawLoad = await openClean('TypedByteLoad.compute');
    const loadPair = 'ProbeResource.Load<float2>(0)';
    await expectSignature(rawLoad, loadPair, '0', 0, /^float2 Load<float2>\(uint address\)$/, 1);
    await replaceCompletion(rawLoad, loadPair + '.y', 'y', ['x', 'y', 'r', 'g'], ['z', 'w']);
    const rawStatus = await openClean('TypedByteLoadStatus.compute');
    await expectSignature(rawStatus, 'ProbeResource.Load<float2>(0, status)', 'status', 1,
        /^float2 Load<float2>\(uint address, out uint status\)$/, 2);
    const rawStruct = await openClean('TypedByteLoadStruct.compute');
    await replaceCompletion(rawStruct, 'ProbeResource.Load<Payload>(0).value', 'value', ['value'], ['w'], 0);
    const rawStore = await openClean('TypedRWByteStore.compute');
    await expectSignature(rawStore, 'ProbeResource.Store<Payload>(0, payload)', 'payload', 1,
        /^void Store<Payload>\(uint address, Payload value\)$/, 2);
    const rawArray = await openClean('TypedRWByteArrayDxc.compute');
    await expectSignature(rawArray, 'ProbeResource.Store<float2[2]>(16, values)', 'values', 1,
        /^void Store<float2\[2\]>\(uint address, float2\[2\] value\)$/, 2);
    const deducedStore = await openClean('TypedRWByteStoreDeduced.compute');
    await expectSignature(deducedStore, 'ProbeResource.Store(0, payload)', 'payload', 1,
        /^void Store\(uint address, Payload value\)$/, 2);

    const negatives = [
        ['GatherBadOffsetCount.shader', resource, 'ProbeResource.GatherGreen(ProbePointClampSampler, float2(0, 0), int2(0, 0), int2(0, 0), int2(0, 0))',
            'ProbeResource.GatherGreen(ProbePointClampSampler, float2(0, 0), int2(0, 0), int2(0, 0), int2(0, 0))'],
        ['MsBadLocation.shader', resource, 'ProbeResource.Load(int2(0, 0), 0)', 'int2(0, 0)'],
        ['MsBadStatus.shader', resource, 'int2(0, 0), 0u)', '0u'],
        ['OneDArrayBadLocation.shader', resource, 'ProbeResource.Sample(ProbePointClampSampler, float1(0.5))', 'float1(0.5)'],
        ['CmpSampler.shader', resource, 'SampleCmp(ProbePointClampSampler,', 'ProbePointClampSampler'],
        ['CmpSwizzle.shader', 'hlsl-invalid-swizzle', '0.5).y;', 'y'],
        ['GatherBadWidth.shader', resource, 'Gather(ProbePointClampSampler, float2(0, 0))', 'float2(0, 0)'],
        ['DimsExpr.shader', resource, 'GetDimensions(width + 1, height)', 'width + 1'],
        ['DimsReadOnly.shader', resource, 'GetDimensions(width, height)', 'width'],
        ['DimsVector.shader', resource, 'GetDimensions(width, height)', 'width'],
        ['DimsVoid.shader', member, 'GetDimensions(width, height).x', 'x'],
        ['CubeLoad.shader', member, 'ProbeResource.Load(int4(0, 0, 0, 0))', 'Load'],
        ['CubeGatherOffset.shader', resource, 'float3(1, 0, 0), int2(0, 0)', 'int2(0, 0)'],
        ['Read2DIndexWide.shader', index, 'ProbeResource[uint3(0, 0, 0)]', 'uint3(0, 0, 0)'],
        ['Write2DScalar.compute', index, 'ProbeResource[0].y', '0'],
        ['ByteIndex.compute', index, 'ProbeResource[0]', '0'],
        ['RWByteStoreWidth.compute', resource, 'Store4(0, uint2(1, 2))', 'uint2(1, 2)'],
        ['AppendBad.compute', resource, 'Append(float2(1, 2))', 'float2(1, 2)']
    ];
    const bad = await Promise.all(negatives.map(async ([name, ...expected]) => [await open(name), expected]));
    const originals = [...clean, ...bad.map(([doc]) => doc)]
        .map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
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
    console.log('ADA_CHECK HLSL expanded texture and buffer APIs, active overloads, return types, and diagnostic ranges');
}
