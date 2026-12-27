const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslFunctionSelection, partialHlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');

async function fixture(body, partial = true, options = {}) {
    const main = path.resolve('fixture', 'Main.compute');
    const header = path.resolve('fixture', 'Mix.hlsl');
    const definitions = [
        'namespace First {',
        'float Mix(float value, float factor) { return value * factor; }',
        'float Mix(float2 value, float factor) { return value.x * factor; }',
        '}',
        'namespace Second { float Mix(uint value, uint factor) { return value * factor; } }'
    ].join('\r\n');
    const marked = '// 🎨 recorded UTF-16 offsets\r\n#include "Mix.hlsl"\r\n' + body;
    const caret = marked.indexOf('|');
    assert.ok(caret >= 0);
    const source = marked.slice(0, caret) + marked.slice(caret + 1);
    const snapshots = new Map([[main, Object.freeze({file: main, text: source, version: 1})],
        [header, Object.freeze({file: header, text: definitions, version: null})]]);
    const segment = Object.freeze({offset: 0, text: source});
    const programs = hlslPrograms(main, source);
    const select = partial ? partialHlslFunctionSelection : hlslFunctionSelection;
    const chosen = select(segment, caret);
    if (options.protected && !chosen) return;
    assert.ok(chosen);
    const result = await indexHlslFunction(chosen, main, {
        programs,
        async read(file) { return snapshots.get(file); },
        async resolve(_from, specifier) { return specifier === 'Mix.hlsl' ? header : undefined; },
        cancelled: () => false,
        includeCandidates: options.includeCandidates ?? true,
        editorIncludes: false
    }, options.newName);
    assert.equal(snapshots.get(main).text, source);
    assert.equal(programs[0].segments[0].text, source);
    if (!options.protected) assert.ok(result);
    return result;
}

const firstTypes = result => result.visible.map(item => item.token.parameters[0].type);

test('selects by the completed local argument without hiding siblings or showing other namespaces', async () => {
    const vector = await fixture('void Run(float2 local) { First::Mix(local, |; }');
    assert.deepEqual(firstTypes(vector), ['float', 'float2']);
    assert.equal(vector.active.token.parameters[0].type, 'float2');
    const scalar = await fixture('void Run(float local) { ::First::Mix(local, |; }');
    assert.deepEqual(firstTypes(scalar), ['float', 'float2']);
    assert.equal(scalar.active.token.parameters[0].type, 'float');
});

test('preserves visible overloads for an unknown argument and keeps complete call behavior', async () => {
    const unknown = await fixture('void Run() { First::Mix(Unknown, |; }');
    assert.deepEqual(firstTypes(unknown), ['float', 'float2']);
    assert.equal(unknown.active, undefined);
    const complete = await fixture('void Run(float2 local) { float value = ::First::M|ix(local, float(2)); }', false);
    assert.equal(complete.ambiguous, false);
    assert.equal(complete.definition.token.parameters[0].type, 'float2');
    assert.deepEqual(firstTypes(complete), ['float', 'float2']);
});

test('does not prove macro-qualified or inactive prefixes or expose them to rename', async () => {
    const macro = await fixture('#define TARGET First\nvoid Run(float local) { TARGET::Mix(local, |; }', true, {protected: true});
    assert.ok(!macro?.active);
    const inactive = await fixture(
        'void Run(float2 local) {\n#if 0\nFirst::Mix(local, |;\n#endif\n}', true, {protected: true});
    assert.ok(!inactive?.active);
    const rename = await fixture('void Run(float2 local) { First::Mix(local, |; }', true,
        {protected: true, includeCandidates: false, newName: 'RenamedMix'});
    assert.equal(rename, undefined);
});
