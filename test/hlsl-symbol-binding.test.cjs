const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {buildHlslSymbolGraph, hlslGraphOccurrence, indexHlslSymbol} = require('../out/hlslSymbolGraph');
const {unknownMacro} = require('../out/preprocessor');

const root = path.resolve('fixture', 'Assets');
const program = path.join(root, 'Symbols.compute');
const definitions = path.join(root, 'Definitions.hlsl');

function fixture(lines, headerLines = []) {
    const source = ['// 🎨 UTF-16 offsets', ...lines].join('\r\n');
    const header = ['// 🎨 separate physical source', ...headerLines].join('\r\n');
    const files = new Map([[program, source], [definitions, header]]);
    return {
        source, header,
        pass: {file: program, id: program, label: 'Symbols', offset: 0, segments: [{offset: 0, text: source}]},
        async read(file) { return files.get(file); },
        async resolve(from, specifier) {
            const file = path.resolve(path.dirname(from), specifier);
            return files.has(file) ? file : undefined;
        }
    };
}

function at(text, marker, name) {
    const start = text.indexOf(marker);
    assert.notEqual(start, -1, marker);
    const within = marker.indexOf(name);
    assert.notEqual(within, -1, name);
    return start + within;
}

const shadowing = () => fixture([
    '#include "Definitions.hlsl"',
    'float ReadGlobal() { return Tone; }',
    'float ReadLocal(float Tone) { return Tone * 2; }',
    'float ReadBlock() {',
    '    float fromGlobal = Tone;',
    '    { float Tone = 3; fromGlobal += Tone; }',
    '    Payload value;',
    '    PayloadAlias aliased;',
    '    value.Tone = fromGlobal;',
    '    return Tone + value.Tone;',
    '}'
], [
    'float Tone;',
    'struct Payload { float Tone; };',
    'typedef Payload PayloadAlias;'
]);

const macroTimeline = () => fixture([
    '#include "Definitions.hlsl"',
    'float Before() { return SHIFT(2); }',
    '#undef SHIFT',
    'float AfterUndef(float SHIFT) { return SHIFT; }',
    '#define SHIFT(x) ((x) + 5)',
    'float AfterDefine() { return SHIFT(2); }',
    '#define ADVANCE(step) ((step) + SCALE)',
    'float Apply(float step) { return ADVANCE(step); }'
], ['#define SHIFT(x) ((x) + 1)', '#define SCALE 2']);

const conditional = () => fixture([
    '#if BRIGHT_MODE',
    '#include "Definitions.hlsl"',
    '#else',
    'float Result = 0;',
    '#endif',
    'float Read() { return Result; }'
], ['float Result = 1;']);

async function build(workspace, options) {
    return buildHlslSymbolGraph(workspace.pass, workspace.read, workspace.resolve, () => false, options);
}

function binding(graph, text, marker, name, file = program) {
    const offset = at(text, marker, name);
    const occurrence = hlslGraphOccurrence(graph, file, offset);
    if (!occurrence) return undefined;
    assert.equal(occurrence.name, name);
    assert.deepEqual([occurrence.start, occurrence.end], [offset, offset + name.length]);
    const declaration = occurrence.declaration;
    return [declaration.kind, declaration.file, declaration.start];
}

test('binds same-spelled locals and global variables without capturing struct fields', async () => {
    const workspace = shadowing();
    const {source, header} = workspace;
    const graph = await build(workspace);
    assert.equal(graph.complete, true);
    const global = ['variable', definitions, at(header, 'float Tone;', 'Tone')];
    assert.deepEqual(binding(graph, source, 'return Tone; }', 'Tone'), global);
    assert.deepEqual(binding(graph, source, 'fromGlobal = Tone', 'Tone'), global);
    assert.deepEqual(binding(graph, source, 'return Tone + value.Tone;', 'Tone'), global);

    const parameter = ['variable', program, at(source, 'ReadLocal(float Tone)', 'Tone')];
    assert.deepEqual(binding(graph, source, 'return Tone * 2;', 'Tone'), parameter);
    const block = ['variable', program, at(source, 'float Tone = 3;', 'Tone')];
    assert.deepEqual(binding(graph, source, 'fromGlobal += Tone;', 'Tone'), block);
    assert.notDeepEqual(binding(graph, source, 'value.Tone =', 'Tone'), global);
    assert.deepEqual(binding(graph, source, 'Payload value', 'Payload'),
        ['type', definitions, at(header, 'struct Payload', 'Payload')]);
    assert.deepEqual(binding(graph, source, 'PayloadAlias aliased', 'PayloadAlias'),
        ['type', definitions, at(header, 'Payload PayloadAlias', 'PayloadAlias')]);
});

test('binds macro uses to the active definition at each source position', async () => {
    const workspace = macroTimeline();
    const {source, header} = workspace;
    const graph = await build(workspace);
    assert.equal(graph.complete, true);
    assert.deepEqual(binding(graph, source, 'return SHIFT(2); }', 'SHIFT'),
        ['macro', definitions, at(header, '#define SHIFT', 'SHIFT')]);
    assert.deepEqual(binding(graph, source, 'return SHIFT; }', 'SHIFT'),
        ['variable', program, at(source, 'float SHIFT)', 'SHIFT')]);
    assert.deepEqual(binding(graph, source, 'AfterDefine() { return SHIFT(2); }', 'SHIFT'),
        ['macro', program, at(source, '#define SHIFT', 'SHIFT')]);
    assert.deepEqual(binding(graph, source, 'ADVANCE(step);', 'ADVANCE'),
        ['macro', program, at(source, '#define ADVANCE', 'ADVANCE')]);
    assert.equal(binding(graph, source, '(step) + SCALE', 'step'), undefined);
});

test('selects definitions through active includes without inferring one under an uncertain branch', async () => {
    const workspace = conditional();
    const {source, header} = workspace;
    const use = 'return Result;';
    const bright = await build(workspace, {macros: new Map([['BRIGHT_MODE', '1']])});
    const dim = await build(workspace);
    const uncertain = await build(workspace, {macros: new Map([['BRIGHT_MODE', unknownMacro]])});
    assert.equal(bright.complete, true);
    assert.equal(dim.complete, true);
    assert.deepEqual(binding(bright, source, use, 'Result'),
        ['variable', definitions, at(header, 'float Result', 'Result')]);
    assert.deepEqual(binding(dim, source, use, 'Result'),
        ['variable', program, at(source, 'float Result', 'Result')]);
    assert.equal(binding(uncertain, source, use, 'Result'), undefined);
});

test('withholds rename when a shared physical reference binds differently across Pass contexts', async () => {
    const workspace = conditional();
    const {source, header} = workspace;
    const bright = await build(workspace, {macros: new Map([['BRIGHT_MODE', '1']])});
    const dim = await build(workspace);
    const use = at(source, 'return Result;', 'Result');
    const declaration = at(header, 'float Result', 'Result');
    const single = indexHlslSymbol([bright], program, use, 'RenamedResult');
    assert.equal(single.safe, true);
    assert.equal(single.conflict, false);
    assert.equal(indexHlslSymbol([bright, dim], program, use, 'RenamedResult'), undefined);

    const across = indexHlslSymbol([bright, dim], definitions, declaration, 'RenamedResult');
    assert.equal(across.safe, false);
    assert.equal(across.conflict, false);
    assert.equal(across.chosen.declaration.file, definitions);
});

test('withholds rename when another Pass may include the declaration under an unknown condition', async () => {
    const workspace = fixture(['#include "Definitions.hlsl"', 'float Read() { return Tone; }'], ['float Tone;']);
    const certain = await build(workspace);
    const other = path.join(root, 'Other.shader');
    const text = ['#if BRIGHT_MODE', '#include "Definitions.hlsl"', '#endif', 'float MaybeRead() { return Tone; }'].join('\r\n');
    const pass = {...workspace.pass, file: other, id: other, segments: [{offset: 0, text}]};
    const uncertain = await buildHlslSymbolGraph(pass, async file => file === other ? text : workspace.read(file),
        workspace.resolve, () => false, {macros: new Map([['BRIGHT_MODE', unknownMacro]])});

    const declaration = at(workspace.header, 'float Tone;', 'Tone');
    assert.equal(indexHlslSymbol([certain], definitions, declaration, 'ToneRenamed').safe, true);
    assert.ok(uncertain.possibleIncludes.has(definitions));
    assert.equal(indexHlslSymbol([certain, uncertain], definitions, declaration, 'ToneRenamed').safe, false);
});

test('binds qualified globals and named types to the correct reopened namespace across includes', async () => {
    const workspace = fixture([
        '#include "Definitions.hlsl"',
        'namespace ScopeA {',
        '    namespace Nested {',
        '        float Bonus;',
        '        float Read() { return Tone + Bonus; }',
        '    }',
        '}',
        'float Render() {',
        '    ScopeA::Payload a;',
        '    ScopeB::Payload b;',
        '    ScopeA::Alias aliasA;',
        '    ScopeB::Alias aliasB;',
        '    return ScopeA::Tone + ScopeB::Tone + ScopeA::Nested::Bonus;',
        '}'
    ], [
        'namespace ScopeA {',
        '    float Tone = 1;',
        '    struct Payload { float red; };',
        '    typedef Payload Alias;',
        '}',
        'namespace ScopeB {',
        '    float Tone = 2;',
        '    struct Payload { float blue; };',
        '    typedef float4 Alias;',
        '}'
    ]);
    const {source, header} = workspace;
    const graph = await build(workspace);
    assert.equal(graph.complete, true);
    for (const [use, token, declaration, kind] of [
        ['ScopeA::Tone', 'Tone', 'float Tone = 1;', 'variable'],
        ['ScopeB::Tone', 'Tone', 'float Tone = 2;', 'variable'],
        ['ScopeA::Payload', 'Payload', 'struct Payload { float red; };', 'type'],
        ['ScopeB::Payload', 'Payload', 'struct Payload { float blue; };', 'type'],
        ['ScopeA::Alias', 'Alias', 'typedef Payload Alias;', 'type'],
        ['ScopeB::Alias', 'Alias', 'typedef float4 Alias;', 'type'],
        ['return Tone + Bonus', 'Tone', 'float Tone = 1;', 'variable']
    ]) {
        assert.deepEqual(binding(graph, source, use, token), [kind, definitions, at(header, declaration, token)], use);
    }
    assert.deepEqual(binding(graph, source, 'ScopeA::Nested::Bonus', 'Bonus'),
        ['variable', program, at(source, 'float Bonus;', 'Bonus')]);
});

test('limits unqualified visibility and follows lexical or root-qualified paths through local shadowing', async () => {
    const workspace = fixture([
        'float RootValue;',
        'namespace ScopeA {',
        '    float Tone;',
        '    namespace Nested { float Bonus; }',
        '}',
        'namespace ScopeB {',
        '    float OnlyB;',
        '    namespace ScopeA { float Tone; }',
        '    float Read(float Tone) {',
        '        float local = Tone;',
        '        float inner = ScopeA::Tone;',
        '        float root = ::ScopeA::Tone;',
        '        return local + inner + root;',
        '    }',
        '}',
        'float Outside() { return RootValue; }'
    ]);
    const {source} = workspace;
    const graph = await build(workspace);
    const local = ['variable', program, at(source, 'Read(float Tone)', 'Tone')];
    const nested = ['variable', program, at(source, 'namespace ScopeA { float Tone; }', 'Tone')];
    const global = ['variable', program, at(source, '    float Tone;', 'Tone')];
    assert.deepEqual(binding(graph, source, 'float local = Tone;', 'Tone'), local);
    assert.deepEqual(binding(graph, source, 'float inner = ScopeA::Tone;', 'Tone'), nested);
    assert.deepEqual(binding(graph, source, '::ScopeA::Tone', 'Tone'), global);
    const atReturn = at(source, 'return local + inner', 'local');
    const inspect = (offset, qualifier) => graph.visibleAt(program, offset, qualifier);
    const unqualified = inspect(atReturn);
    assert.ok(unqualified.some(symbol => symbol.name === 'OnlyB'));
    assert.ok(unqualified.some(symbol => symbol.name === 'RootValue'));
    assert.ok(!unqualified.some(symbol => symbol.name === 'Bonus'));
    const visibleNames = (offset, qualifier) => inspect(offset, qualifier).map(symbol => symbol.name);
    assert.deepEqual(visibleNames(atReturn, '::ScopeA'), ['Tone']);
    assert.deepEqual(visibleNames(atReturn, '::ScopeA::Nested'), ['Bonus']);
    const outside = at(source, 'return RootValue', 'RootValue');
    assert.deepEqual(visibleNames(outside, 'ScopeA::Nested'), ['Bonus']);
    assert.ok(!visibleNames(outside).some(name => ['OnlyB', 'Tone', 'Bonus'].includes(name)));
});

test('blocks renaming a qualified symbol when an unknown branch can refer to it', async () => {
    const workspace = fixture([
        'namespace ScopeA { float Tone; }',
        'float Known() { return ScopeA::Tone; }',
        '#if FEATURE',
        'float Maybe() { return ScopeA::Tone; }',
        '#endif'
    ]);
    const {source} = workspace;
    const declaration = at(source, 'namespace ScopeA { float Tone; }', 'Tone');
    const known = await build(workspace);
    assert.equal(indexHlslSymbol([known], program, declaration, 'ToneRenamed').safe, true);

    const uncertain = await build(workspace, {macros: new Map([['FEATURE', unknownMacro]])});
    assert.equal(indexHlslSymbol([uncertain], program, declaration, 'ToneRenamed').safe, false);
    assert.equal(binding(uncertain, source, 'float Maybe() { return ScopeA::Tone;', 'Tone'), undefined);
});

test('inherits the namespace at a header include site without leaking declarations to the root', async () => {
    const declarations = ['float Tone = 1;', 'struct Payload { float weight; };'];
    const scoped = fixture([
        'namespace ScopeA {',
        '#include "Definitions.hlsl"',
        '    float Inside() { return Tone; }',
        '}',
        'float Outside() { ScopeA::Payload value; return ScopeA::Tone; }',
        'float Invalid() { return Tone * 2; }'
    ], declarations);
    const graph = await build(scoped);
    assert.equal(graph.complete, true);
    const tone = at(scoped.header, declarations[0], 'Tone');
    const payload = at(scoped.header, declarations[1], 'Payload');
    for (const site of ['Inside() { return Tone;', 'ScopeA::Tone'])
        assert.deepEqual(binding(graph, scoped.source, site, 'Tone'), ['variable', definitions, tone]);
    assert.deepEqual(binding(graph, scoped.source, 'ScopeA::Payload', 'Payload'), ['type', definitions, payload]);
    assert.equal(binding(graph, scoped.source, 'return Tone * 2', 'Tone'), undefined);
    const outside = at(scoped.source, 'ScopeA::Payload', 'Payload');
    assert.ok(!graph.visibleAt(program, outside).some(symbol => symbol.name === 'Tone' || symbol.name === 'Payload'));
    assert.deepEqual(graph.visibleAt(program, outside, '::ScopeA').map(symbol => symbol.name).sort(), ['Payload', 'Tone']);

    const repeated = fixture([
        'namespace ScopeA {',
        '#include "Definitions.hlsl"',
        '}',
        'namespace ScopeB {',
        '#include "Definitions.hlsl"',
        '}',
        'float Outside() { return ScopeA::Tone + ScopeB::Tone; }'
    ], declarations);
    const repeatedGraph = await build(repeated);
    const rename = indexHlslSymbol([repeatedGraph], definitions, tone, 'ToneRenamed');
    if (rename?.safe) {
        const proven = new Set(rename.occurrences.filter(site => site.file === program).map(site => site.start));
        assert.ok(proven.has(at(repeated.source, 'ScopeA::Tone', 'Tone')));
        assert.ok(proven.has(at(repeated.source, 'ScopeB::Tone', 'Tone')));
    }
});

test('reports the exact unresolved operand in a namespace without losing its bound sibling', async () => {
    const workspace = fixture(['namespace ScopeA { float Tone; float Read() { return Tone + MissingValue; } }']);
    const {source} = workspace;
    const graph = await build(workspace);
    const missing = at(source, 'Tone + MissingValue', 'MissingValue');
    assert.deepEqual(graph.unresolved.map(({file, name, start, end}) => ({file, name, start, end})), [
        {file: program, name: 'MissingValue', start: missing, end: missing + 'MissingValue'.length}
    ]);
    assert.deepEqual(binding(graph, source, 'return Tone + MissingValue', 'Tone'),
        ['variable', program, at(source, 'float Tone;', 'Tone')]);
});

test('guards qualified references when their namespace token is replaced by a macro', async () => {
    const workspace = fixture([
        'namespace ScopeA { float Tone; }',
        'namespace ScopeB { float Tone; }',
        '#define ScopeA ScopeB',
        'float Read() { return ScopeA::Tone; }'
    ]);
    const graph = await build(workspace);
    const {source} = workspace;
    assert.equal(binding(graph, source, 'ScopeA::Tone', 'Tone'), undefined);
    const definition = at(source, 'namespace ScopeA { float Tone; }', 'Tone');
    assert.equal(indexHlslSymbol([graph], program, definition, 'ToneRenamed').safe, false);
});
