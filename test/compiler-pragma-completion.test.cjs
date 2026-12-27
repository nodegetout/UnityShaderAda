const assert = require('node:assert/strict');
const {test} = require('node:test');
const {compilerPragmaCompletion, compilerPragmaHover} = require('../out/compilerPragma');

const version = '2022.3.62f3';

function complete(source, marker, startInMarker = 0, keywords = []) {
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, marker);
    return compilerPragmaCompletion(source, at + startInMarker, keywords, version);
}

function labels(result) {
    assert.ok(result);
    return new Set(result.items.map(item => item.label));
}

test('suggests Shader Model values only in the target version slot and replaces the entire token', () => {
    const source = '// 🎨 UTF-16 prefix\r\n  #pragma target 4.5 FEATURE_A';
    const candidate = complete(source, '4.5', '4.'.length, ['FEATURE_A', 'FEATURE_B']);
    const start = source.indexOf('4.5');
    assert.deepEqual([candidate.start, candidate.end], [start, start + '4.5'.length]);
    assert.ok(labels(candidate).has('4.5'));
    assert.ok(!labels(candidate).has('FEATURE_B'));
    assert.ok(candidate.items.find(item => item.label === '4.5').detail);
    const hover = compilerPragmaHover(source, start + 1, version);
    assert.equal(hover.label, '4.5');
    assert.deepEqual([hover.start, hover.end], [candidate.start, candidate.end]);
    assert.ok(hover.detail || hover.documentation);

    const empty = '#pragma target ';
    const offered = compilerPragmaCompletion(empty, empty.length, [], version);
    assert.deepEqual([offered.start, offered.end], [empty.length, empty.length]);
    for (const model of ['3.0', '4.5', '5.0']) assert.ok(labels(offered).has(model), model);
});

test('offers target keywords without a colon and filters other keywords in the same slot', () => {
    const source = '#pragma target 4.5 FEATURE_FIRST FEATURE_EDIT FEATURE_LAST\r\n';
    const keywords = ['FEATURE_FIRST', 'FEATURE_EDIT', 'FEATURE_LAST', 'FEATURE_NEW'];
    const result = complete(source, 'FEATURE_EDIT', 0, keywords);
    const start = source.indexOf('FEATURE_EDIT');
    assert.deepEqual([result.start, result.end], [start, start + 'FEATURE_EDIT'.length]);
    assert.deepEqual(labels(result), new Set(['FEATURE_EDIT', 'FEATURE_NEW']));
});

test('separates required features, colon keyword tail, and renderer API slots', () => {
    const requireLine = '#pragma require integers derivatives samplelod : META_FIRST META_EDIT META_LAST';
    const keywords = ['META_FIRST', 'META_EDIT', 'META_LAST', 'META_NEW'];
    const features = complete(requireLine, 'derivatives', 0, keywords);
    assert.ok(labels(features).has('derivatives'));
    assert.ok(!labels(features).has('integers') && !labels(features).has('samplelod'));
    assert.ok(!labels(features).has('META_NEW'));
    const scope = complete(requireLine, 'META_EDIT', 0, keywords);
    assert.deepEqual(labels(scope), new Set(['META_EDIT', 'META_NEW']));
    assert.equal(requireLine.slice(scope.start, scope.end), 'META_EDIT');

    for (const pragma of ['only_renderers', 'exclude_renderers']) {
        const rendererLine = `#pragma ${pragma} d3d11 metal vulkan`;
        const renderers = complete(rendererLine, 'metal', 0, keywords);
        assert.equal(rendererLine.slice(renderers.start, renderers.end), 'metal');
        assert.ok(labels(renderers).has('metal') && labels(renderers).has('glcore'));
        assert.ok(!labels(renderers).has('d3d11') && !labels(renderers).has('vulkan'));
        assert.ok(!labels(renderers).has('META_NEW'));
    }
});

test('maps continued CRLF pragma completion and hover to physical source, ignoring comments', () => {
    const source = [
        '/* 🎨 #pragma target 5.0 */',
        '#pragma require integers \\',
        '    derivatives : FEATURE',
        '#pragma only_renderers \\',
        '    metal // vulkan',
        'float value; // #pragma target 4.5'
    ].join('\r\n');
    const result = complete(source, 'metal', 2);
    const start = source.indexOf('metal');
    assert.deepEqual([result.start, result.end], [start, start + 'metal'.length]);
    for (const name of ['derivatives', 'metal']) {
        const offset = source.indexOf(name);
        const hover = compilerPragmaHover(source, offset + 1, version);
        assert.equal(hover.label, name);
        assert.deepEqual([hover.start, hover.end], [offset, offset + name.length]);
        assert.ok(hover.detail || hover.documentation);
    }
    for (const marker of ['5.0', 'vulkan', '4.5', 'value']) {
        const offset = source.indexOf(marker) + 1;
        assert.equal(compilerPragmaCompletion(source, offset, ['FEATURE'], version), undefined, marker);
        assert.equal(compilerPragmaHover(source, offset, version), undefined, marker);
    }
    const unrelated = '#pragma vertex VertexMain';
    assert.equal(compilerPragmaCompletion(unrelated, unrelated.length, [], version), undefined);
});

test('filters model-specific feature and renderer catalogs for the detected Unity version', () => {
    const renderer = '#pragma only_renderers ';
    const requireLine = '#pragma require ';
    const atEnd = (source, editor) => compilerPragmaCompletion(source, source.length, [], editor);
    for (const editor of ['2019.4.41f2', '2022.3.62f3']) {
        const completion = atEnd(renderer, editor);
        const offered = labels(completion);
        assert.ok(offered.has('gles'));
        const gles = completion.items.find(item => item.label === 'gles');
        const manualVersion = editor.split('.').slice(0, 2).join('.');
        assert.equal(gles.documentation.split('\n').at(-1),
            `[Unity Manual](https://docs.unity3d.com/${manualVersion}/Documentation/Manual/SL-ShaderCompilationAPIs.html)`);
        assert.ok(!offered.has('playstation'));
        assert.ok(!labels(atEnd(requireLine, editor)).has('wavebasic'));
    }
    for (const editor of ['6000.7.1f1', '7000.0.0b2']) {
        const offered = labels(atEnd(renderer, editor));
        assert.ok(!offered.has('gles'));
        assert.ok(offered.has('playstation'));
        const wave = atEnd(requireLine, editor).items.find(item => item.label === 'wavebasic');
        assert.equal(wave.documentation.split('\n').at(-1),
            '[Unity Manual](https://docs.unity.com/en-us/engine/6000.7/manual/materials-and-shaders/shaders/reference/sl-pragma-require)');
    }
    assert.ok(!labels(atEnd(requireLine, '6000.0.0f1')).has('wavebasic'));
});
