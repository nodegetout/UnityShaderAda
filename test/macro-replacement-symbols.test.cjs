const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {buildHlslSymbolGraph, hlslGraphOccurrence, indexHlslSymbol} = require('../out/hlslSymbolGraph');

const root = path.resolve('fixture', 'Assets');
const program = path.join(root, 'Macros.compute');
const header = path.join(root, 'Aliases.hlsl');

async function graphFor(lines, headers = [], options) {
    const source = ['// 🎨 physical UTF-16 offsets', ...lines].join('\r\n');
    const shared = ['// 🎨 replacement tokens', ...headers].join('\r\n');
    const files = new Map([[program, source], [header, shared], [path.join(root, 'Definitions.hlsl'), ''], [path.join(root, 'ALIAS'), '']]);
    const pass = {file: program, id: program, label: 'Macros', offset: 0, segments: [{offset: 0, text: source}]};
    const graph = await buildHlslSymbolGraph(pass, async file => files.get(file),
        async (from, specifier) => {
            const file = path.resolve(path.dirname(from), specifier);
            return files.has(file) ? file : undefined;
        }, () => false, options);
    return {source, shared, graph};
}

function position(text, line, name) {
    const lineStart = text.indexOf(line);
    const tokenStart = line.indexOf(name);
    assert.ok(lineStart >= 0 && tokenStart >= 0, `${name} in ${line}`);
    return lineStart + tokenStart;
}

test('binds direct and transitive replacement tokens to definitions visible at invocation', async () => {
    const {source, shared, graph} = await graphFor([
        '#define SOURCE 1',
        '#include "Aliases.hlsl"',
        '#undef SOURCE',
        '#define SOURCE 2',
        'float ReadDirect() { return ALIAS; }',
        'float ReadIndirect() { return FORWARD(3); }'
    ], ['#define ALIAS SOURCE', '#define FORWARD(value) (ALIAS + value)']);
    assert.equal(graph.complete, true);
    const sourceUse = position(shared, '#define ALIAS SOURCE', 'SOURCE');
    const aliasUse = position(shared, '#define FORWARD(value) (ALIAS + value)', 'ALIAS');
    const sourceDefinition = position(source, '#define SOURCE 2', 'SOURCE');
    const sourceBinding = hlslGraphOccurrence(graph, header, sourceUse);
    assert.equal(sourceBinding.declaration.file, program);
    assert.equal(sourceBinding.declaration.start, sourceDefinition);
    assert.deepEqual([sourceBinding.start, sourceBinding.end], [sourceUse, sourceUse + 'SOURCE'.length]);
    assert.equal(hlslGraphOccurrence(graph, header, aliasUse).declaration.start, position(shared, '#define ALIAS', 'ALIAS'));
});

test('leaves a shared replacement occurrence unbound and disables rename when invocation targets differ', async () => {
    const {source, shared, graph} = await graphFor([
        '#define SOURCE 1',
        '#include "Aliases.hlsl"',
        'float First() { return ALIAS; }',
        '#undef SOURCE',
        '#define SOURCE 2',
        'float Second() { return ALIAS; }'
    ], ['#define ALIAS SOURCE']);
    assert.equal(graph.complete, true);
    const sourceUse = position(shared, '#define ALIAS SOURCE', 'SOURCE');
    assert.equal(hlslGraphOccurrence(graph, header, sourceUse), undefined);
    for (const definition of ['#define SOURCE 1', '#define SOURCE 2']) {
        const occurrence = indexHlslSymbol([graph], program, position(source, definition, 'SOURCE'), 'RENAMED');
        assert.equal(occurrence.safe, false);
        assert.ok(!occurrence.occurrences.some(site => site.file === header && site.start === sourceUse));
    }
});

test('does not treat stringification, token-paste operands or formal parameters as ordinary macro references', async () => {
    const {shared, graph} = await graphFor([
        '#define SOURCE 1',
        '#define value 2',
        '#include "Aliases.hlsl"',
        'float Read() { return PASTE(3) + ID(4); }',
        '#include STRINGIFY(Definitions.hlsl)'
    ], ['#define PASTE(x) SOURCE ## x', '#define STRINGIFY(x) #x', '#define ID(value) value']);
    assert.equal(graph.complete, true);
    for (const [line, token, shift] of [
        ['#define PASTE(x) SOURCE ## x', 'SOURCE', 0],
        ['#define STRINGIFY(x) #x', '#x', 1],
        ['#define ID(value) value', ') value', 2]
    ]) {
        const offset = position(shared, line, token) + shift;
        assert.equal(hlslGraphOccurrence(graph, header, offset), undefined, line);
    }
});

test('withholds definition and rename if another invocation has no active replacement definition', async () => {
    const {source, shared, graph} = await graphFor([
        '#define SOURCE 1',
        '#include "Aliases.hlsl"',
        'float First() { return ALIAS; }',
        '#undef SOURCE',
        'float Second() { return ALIAS; }'
    ], ['#define ALIAS SOURCE']);
    const sourceUse = position(shared, '#define ALIAS SOURCE', 'SOURCE');
    const declaration = position(source, '#define SOURCE 1', 'SOURCE');
    assert.equal(hlslGraphOccurrence(graph, header, sourceUse), undefined);
    assert.equal(indexHlslSymbol([graph], program, declaration, 'RENAMED').safe, false);
});

test('requires an actual macro expansion to prove a binding in its replacement list', async () => {
    for (const use of ['#include STRINGIFY(ALIAS)', 'float NoMacroUse() { return 0; }']) {
        const {source, shared, graph} = await graphFor([
            '#define SOURCE 1', '#include "Aliases.hlsl"', use
        ], ['#define ALIAS SOURCE', '#define STRINGIFY(x) #x']);
        const replacement = position(shared, '#define ALIAS SOURCE', 'SOURCE');
        const declaration = position(source, '#define SOURCE 1', 'SOURCE');
        assert.equal(graph.complete, true, use);
        assert.equal(hlslGraphOccurrence(graph, header, replacement), undefined, use);
        assert.equal(indexHlslSymbol([graph], program, declaration, 'RENAMED').safe, false, use);
    }
});

test('allows rename when a replacement binding is proven in one Pass and dormant in another', async () => {
    const lines = [
        '#define SOURCE 1',
        '#include "Aliases.hlsl"',
        '#if INVOKE_ALIAS',
        'float Read() { return ALIAS; }',
        '#endif'
    ];
    const aliases = ['#define ALIAS SOURCE'];
    const proven = await graphFor(lines, aliases, {macros: new Map([['INVOKE_ALIAS', '1']])});
    const dormant = await graphFor(lines, aliases);
    const definition = position(proven.source, '#define SOURCE 1', 'SOURCE');
    const replacement = position(proven.shared, '#define ALIAS SOURCE', 'SOURCE');
    assert.equal(hlslGraphOccurrence(dormant.graph, header, replacement), undefined);
    const combined = indexHlslSymbol([proven.graph, dormant.graph], program, definition, 'RENAMED');
    assert.equal(combined.safe, true);
    assert.ok(combined.occurrences.some(site => site.file === header && site.start === replacement));
});
