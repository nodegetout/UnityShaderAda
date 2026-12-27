const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {shaderPasses} = require('../out/passContexts');
const {analyzeVariant} = require('../out/variantAnalysis');
const {variantEntryStates, agreedMissingEntries} = require('../out/variantEntryDiagnostics');

const base = path.resolve('fixture');
const shaderFile = path.join(base, 'Entry.shader');
const computeFile = path.join(base, 'Entry.compute');

function shader(...program) {
    return ['Shader "Fixture/Entries" { SubShader { Pass {', 'CGPROGRAM', ...program, 'ENDCG', '} } }'].join('\r\n');
}

async function evaluate(original, includes = {}, options = {}) {
    const file = options.kind === 'compute' ? computeFile : shaderFile;
    const query = options.query ? path.join(base, options.query) : file;
    const files = new Map([[file, original], ...Object.entries(includes).map(([name, text]) => [path.join(base, name), text])]);
    const pass = options.kind === 'compute' ? {file, segments: [{offset: 0, text: original}]} : shaderPasses(file, original)[0];
    const variant = await analyzeVariant(pass, query, 0, new Map(options.macros ?? []),
        async name => files.get(name),
        async (from, specifier) => {
            const candidate = path.resolve(path.dirname(from), specifier);
            return files.has(candidate) ? candidate : undefined;
        }, () => false, {}, [], options.legacyOrdinaryPragmas);
    const text = files.get(query);
    return {variant, query, text,
        states: variantEntryStates(variant, query, text, options.kind ?? 'shader', options.kernel)};
}

function missing(states) {
    return agreedMissingEntries(states).map(({name}) => name);
}

function stateOf(states, name) {
    return states.find(entry => entry.name === name)?.state;
}

test('resolves an active entry through an ordinary include and withholds inactive or uncertain entries', async () => {
    const source = shader('// 🎨 UTF-16 before the pragmas', '#include "Definitions.hlsl"',
        '#if USE_PRESENT', '#pragma geometry Present', '#else', '#pragma geometry Missing', '#endif',
        '#if SHADER_API_METAL', '#pragma hull MaybeHull', 'void MaybeDomain() {}', '#endif',
        '#pragma domain MaybeDomain',
        '#pragma surface SurfaceMain Lambert finalcolor:MissingColor vertex:ExistingVertex');
    const definitions = 'float4 Present() { return 0; }\nvoid SurfaceMain() {}\nvoid ExistingVertex() {}';
    const selected = await evaluate(source, {'Definitions.hlsl': definitions}, {macros: [['USE_PRESENT', '1']]});
    assert.equal(selected.variant.complete, true);
    assert.equal(stateOf(selected.states, 'Present'), 'resolved');
    assert.equal(stateOf(selected.states, 'SurfaceMain'), 'resolved');
    assert.equal(stateOf(selected.states, 'ExistingVertex'), 'resolved');
    assert.ok([undefined, 'inactive'].includes(stateOf(selected.states, 'Missing')));
    assert.equal(stateOf(selected.states, 'MaybeHull'), 'unknown');
    assert.equal(stateOf(selected.states, 'MaybeDomain'), 'unknown');
    assert.deepEqual(missing(selected.states), ['MissingColor']);
    const [diagnostic] = agreedMissingEntries(selected.states);
    const offset = source.indexOf('MissingColor');
    assert.deepEqual([diagnostic.start, diagnostic.end], [offset, offset + 'MissingColor'.length]);

    const other = await evaluate(source, {'Definitions.hlsl': definitions});
    assert.equal(stateOf(other.states, 'Missing'), 'missing');
    assert.ok([undefined, 'inactive'].includes(stateOf(other.states, 'Present')));
    assert.deepEqual(new Set(missing(other.states)), new Set(['Missing', 'MissingColor']));
});

test('tracks whether a pragma was reached through a pure pragma include chain', async () => {
    const source = shader('#include_with_pragmas "Outer.hlsl"');
    const declaration = '#pragma domain MissingDomain\n';
    for (const [outer, expected] of [
        ['#include_with_pragmas "Leaf.hlsl"\n', ['MissingDomain']],
        ['#include "Leaf.hlsl"\n', []]
    ]) {
        const {states} = await evaluate(source, {'Outer.hlsl': outer, 'Leaf.hlsl': declaration}, {query: 'Leaf.hlsl'});
        assert.deepEqual(missing(states), expected);
    }
    const mixed = shader('#include "Outer.hlsl"');
    const {states} = await evaluate(mixed,
        {'Outer.hlsl': '#include_with_pragmas "Leaf.hlsl"\n', 'Leaf.hlsl': declaration}, {query: 'Leaf.hlsl'});
    assert.deepEqual(missing(states), []);
});

test('does not let an inactive or pragma-ineligible repeated include cancel an applicable missing vote', async () => {
    const source = shader(
        '#define FLAG 1', '#include "Leaf.hlsl"', '#include_with_pragmas "Leaf.hlsl"',
        '#undef FLAG', '#include_with_pragmas "Leaf.hlsl"'
    );
    const header = '#if FLAG\n#pragma hull MissingHull\n#endif\n';
    const {variant, states} = await evaluate(source, {'Leaf.hlsl': header}, {query: 'Leaf.hlsl'});
    assert.equal(variant.complete, true);
    assert.equal(variant.sources.filter(item => item.file.endsWith('Leaf.hlsl')).length, 3);
    assert.deepEqual(missing(states), ['MissingHull']);
    assert.equal(agreedMissingEntries(states)[0].start, header.indexOf('MissingHull'));
});

test('reports only the selected Compute kernel and defers for incomplete or stale analysis', async () => {
    const source = ['#pragma kernel Present', '#pragma kernel Missing', '#pragma kernel Unselected',
        '#include "Kernel.hlsl"'].join('\r\n');
    const includes = {'Kernel.hlsl': '[numthreads(1, 1, 1)] void Present(uint3 id : SV_DispatchThreadID) {}'};
    const selected = await evaluate(source, includes, {kind: 'compute', kernel: 'Missing'});
    assert.deepEqual(missing(selected.states), ['Missing']);
    const present = await evaluate(source, includes, {kind: 'compute', kernel: 'Present'});
    assert.equal(stateOf(present.states, 'Present'), 'resolved');
    assert.deepEqual(missing(present.states), []);

    const incomplete = await evaluate(source, {}, {kind: 'compute', kernel: 'Missing'});
    assert.equal(incomplete.variant.complete, false);
    assert.equal(incomplete.states, undefined);
    assert.equal(variantEntryStates(selected.variant, computeFile, source.replace('Missing', 'Changed'), 'compute', 'Missing'), undefined);
});

test('treats possible macro-generated definitions and aliases as unknown', async () => {
    const source = shader('#define ALIAS Known', '#define BUILD(name) void name() {}',
        '#pragma vertex ALIAS', '#pragma fragment Generated', 'void Known() {}', 'BUILD(Generated)');
    const {states} = await evaluate(source);
    assert.equal(stateOf(states, 'ALIAS'), 'unknown');
    assert.equal(stateOf(states, 'Generated'), 'unknown');
    assert.deepEqual(missing(states), []);
});

test('deduplicates applicable votes and withholds missing when another Pass resolves or cannot decide', () => {
    const state = (name, start, kind) => ({name, start, end: start + name.length, state: kind});
    const votes = [
        state('ResolvedElsewhere', 10, 'missing'), state('ResolvedElsewhere', 10, 'resolved'),
        state('UnknownElsewhere', 30, 'unknown'), state('UnknownElsewhere', 30, 'missing'),
        state('StillMissing', 50, 'missing'), state('StillMissing', 50, 'inactive'), state('StillMissing', 50, 'missing'),
        state('InactiveOnly', 70, 'inactive'), state('ResolvedElsewhere', 100, 'missing')
    ];
    assert.deepEqual(agreedMissingEntries(votes).map(({name, start}) => [name, start]),
        [['StillMissing', 50], ['ResolvedElsewhere', 100]]);
});

test('does not mistake a struct method or a prototype for a global entry definition', async () => {
    const source = shader('#pragma vertex StructOnly', '#pragma fragment PrototypeOnly', '#pragma geometry GlobalEntry',
        'struct Hook { void StructOnly() {} };',
        'void PrototypeOnly();',
        'void GlobalEntry() {}');
    const {states} = await evaluate(source);
    assert.deepEqual(missing(states), ['StructOnly', 'PrototypeOnly']);
    assert.equal(stateOf(states, 'GlobalEntry'), 'resolved');
});

test('legacy ordinary includes contribute entry pragmas only for authorized project files', async () => {
    const source = shader('#include "Fragment.hlsl"');
    const includes = {'Fragment.hlsl': '#pragma fragment MissingFragment\n'};
    const query = 'Fragment.hlsl';
    const target = path.join(base, query);
    const modern = await evaluate(source, includes, {query});
    assert.deepEqual(missing(modern.states), []);

    const checked = [];
    const allowed = await evaluate(source, includes, {
        query, legacyOrdinaryPragmas: file => {
            checked.push(file);
            return file === target;
        }
    });
    assert.deepEqual(checked, [target]);
    assert.deepEqual(missing(allowed.states), ['MissingFragment']);

    const denied = await evaluate(source, includes, {query, legacyOrdinaryPragmas: () => false});
    assert.deepEqual(missing(denied.states), []);
});
