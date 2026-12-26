const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');

test('resolves a global function signature across expanded includes and independently compiled shaders', async () => {
    const root = '/project/Assets/';
    const header = root + 'Color.hlsl';
    const sources = new Map([
        [header, ['#ifndef CUSTOM_COLOR_INCLUDED', '#define CUSTOM_COLOR_INCLUDED',
            'float4 Shade(float x) { return x; }', 'float4 Shade(float4 x) { return x; }', '#endif'].join('\n')],
        [root + 'Bridge.hlsl', '#ifndef BRIDGE_INCLUDED\n#define BRIDGE_INCLUDED\n#include "Color.hlsl"\n#endif'],
        [root + 'Scalar.compute', '#pragma kernel Run\n#include "Color.hlsl"\nfloat4 Shade(float x);\nvoid Run() { Shade(1.0); }'],
        [root + 'Vector.compute', '#pragma kernel Run\n#include "Bridge.hlsl"\nvoid Run() { Shade(float4(0,1,0,1)); }'],
        [root + 'Independent.compute', 'float4 Shade(float x) { return 0; }\nvoid Run() { Shade(1.0); }']
    ]);
    function search(query, needle, newName) {
        const text = sources.get(query);
        const offset = text.indexOf(needle);
        assert.notEqual(offset, -1, needle);
        const selected = hlslFunctionSelection({offset: 0, text}, offset);
        assert.ok(selected, needle);
        return indexHlslFunction(selected, query, {
            programs: [...sources].filter(([file]) => file.endsWith('.compute')).flatMap(([file, value]) => hlslPrograms(file, value)),
            async read(file) { const text = sources.get(file); return text && {file, text, version: null}; },
            async resolve(file, specifier) { const next = path.resolve(path.dirname(file), specifier); return sources.has(next) ? next : undefined; },
            cancelled: () => false, editorIncludes: false
        }, newName);
    }
    const scalar = await search(root + 'Scalar.compute', 'Shade(1.0)', 'ShadeScalar');
    assert.equal(scalar.definition.source.file, header);
    assert.equal(scalar.definition.token.parameters[0].type, 'float');
    assert.deepEqual(scalar.occurrences.map(item => [path.basename(item.source.file), item.kind]),
        [['Color.hlsl', 'declaration'], ['Scalar.compute', 'declaration'], ['Scalar.compute', 'call']]);
    assert.ok(scalar.safe && !scalar.conflict);
    const vector = await search(root + 'Vector.compute', 'Shade(float4', 'ShadeVector');
    assert.equal(vector.definition.token.parameters[0].type, 'float4');
    assert.equal(vector.occurrences.length, 2);
    assert.equal((await search(root + 'Scalar.compute', 'Run\n')).definition.token.name, 'Run');

    sources.set(root + 'Independent.compute', 'float4 Shade(float x) { return 0; }\nfloat4 ShadeScalar(float x) { return 0; }');
    assert.equal((await search(header, 'Shade(float x)', 'ShadeScalar')).conflict, false);
    sources.set(root + 'Vector.compute', '#include "Bridge.hlsl"\nvoid Run(float value) { Shade(value); }');
    assert.equal((await search(root + 'Vector.compute', 'Shade(value)')).ambiguous, true);
    assert.equal((await search(header, 'Shade(float x)')).safe, false);

    sources.set(root + 'Vector.compute', '#include "Bridge.hlsl"\nvoid Run() { Shade(float4(0,1,0,1)); ShadeScalar(0); }');
    assert.equal((await search(header, 'Shade(float x)', 'ShadeScalar')).conflict, true);
});
