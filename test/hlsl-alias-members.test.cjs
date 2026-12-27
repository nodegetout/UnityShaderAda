const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {buildHlslSymbolGraph} = require('../out/hlslSymbolGraph');
const {unknownMacro} = require('../out/preprocessor');
const {bindHlslMember} = require('../out/hlslMemberBindings');
const {hlslMemberAccess} = require('../out/hlslMembers');
const {hlslNumericIssues} = require('../out/hlslNumericDiagnostics');

const base = path.resolve('fixture', 'Assets');
const main = path.join(base, 'Alias.compute');
const common = path.join(base, 'Types.hlsl');

async function fixture(lines, headerLines, macros) {
    const text = ['// 🎨 CRLF offsets', ...lines].join('\r\n');
    const header = ['// 🎨 canonical declaration offset', ...headerLines].join('\r\n');
    const files = new Map([[main, text], [common, header]]);
    const graph = await buildHlslSymbolGraph({
        file: main, id: main, label: 'Alias', offset: 0, segments: [{offset: 0, text}]
    }, async file => files.get(file), async (from, specifier) => {
        const resolved = path.resolve(path.dirname(from), specifier);
        return files.has(resolved) ? resolved : undefined;
    }, () => false, {macros});
    return {graph, text, header};
}

test('resolves a typedef chain through the declaration namespace and returns the physical struct', async () => {
    const {graph, text, header} = await fixture([
        '#include "Types.hlsl"',
        'namespace Consumer {',
        '    struct Payload { float wrongField; };',
        '    float Run() { Shared::Second value; return value.weight; }',
        '}'
    ], [
        'namespace Shared {',
        '    struct Payload { float weight; };',
        '    typedef Payload First;',
        '    typedef First Second;',
        '}'
    ]);
    const spelling = 'Shared::Second';
    const resolved = graph.resolveTypeAt(main, text.indexOf(spelling), spelling);
    assert.equal(graph.complete, true);
    assert.ok(resolved);
    assert.equal(resolved.declaration.name, 'Payload');
    assert.equal(resolved.declaration.file, common);
    assert.equal(resolved.declaration.start, header.indexOf('Payload'));
    const local = graph.resolveTypeAt(main, text.indexOf(spelling), 'Payload');
    assert.equal(local.declaration.file, main);
    assert.equal(local.declaration.start, text.indexOf('Payload'));
});

test('canonicalizes numeric generic and fixed array aliases while preserving the rank', async () => {
    const {graph, text} = await fixture([
        '#include "Types.hlsl"',
        'float Run() { Shared::Rows grid; Shared::Vector value; return value.x; }'
    ], [
        'namespace Shared {',
        '    typedef vector<float, 2> Vector;',
        '    typedef Vector Rows[3];',
        '}'
    ]);
    const at = text.indexOf('Shared::Rows');
    assert.equal(graph.resolveTypeAt(main, at, 'Shared::Vector').type, 'float2');
    assert.equal(graph.resolveTypeAt(main, at, 'Shared::Rows').type, 'float2[3]');
});

test('does not infer a transparent alias from a macro, uncertain definition or later include', async () => {
    const {graph, text} = await fixture([
        'float Early() { Shared::Future value; return 0; }',
        '#include "Types.hlsl"',
        'float Late() { Shared::Future value; return 0; }',
        '#define ViaMacro float2',
        '#if MAYBE',
        'typedef float2 Conditional;',
        '#else',
        'typedef uint Conditional;',
        '#endif',
        'float Ambiguous() { Conditional value; return 0; }'
    ], ['namespace Shared { typedef float2 Future; }'], new Map([['MAYBE', unknownMacro]]));
    assert.equal(graph.resolveTypeAt(main, text.indexOf('Shared::Future'), 'Shared::Future'), undefined);
    assert.equal(graph.resolveTypeAt(main, text.lastIndexOf('Shared::Future'), 'Shared::Future').type, 'float2');
    assert.equal(graph.resolveTypeAt(main, text.lastIndexOf('ViaMacro') + 'ViaMacro'.length, 'ViaMacro'), undefined);
    assert.equal(graph.resolveTypeAt(main, text.lastIndexOf('Conditional'), 'Conditional'), undefined);
});

test('feeds physical alias declarations to member lookup and canonical vector shapes to diagnostics', async () => {
    const {graph, text, header} = await fixture([
        '#include "Types.hlsl"',
        'void Run(Shared::Alias item, Shared::Vector narrow, float4 wide) {',
        '    wide = narrow;',
        '    float weight = item.weight;',
        '    float wrong = narrow.z;',
        '}'
    ], [
        'namespace Shared {',
        '    struct Payload { float weight; };',
        '    typedef Payload Alias;',
        '    typedef float2 Vector;',
        '}'
    ]);
    const active = {uri: main, text, offset: 0};
    const shared = {uri: common, text: header, offset: 0};
    const resolve = (source, offset, type) => {
        const result = graph.resolveTypeAt(source.uri, offset, type);
        if (!result?.declaration) return result;
        const {file: uri, name, start} = result.declaration;
        return {...result, declaration: {uri, name, start}};
    };
    const cursor = text.indexOf('item.weight') + 'item.'.length;
    const access = hlslMemberAccess(active, cursor);
    assert.ok(access);
    const binding = bindHlslMember([active], main, [active, shared], access, new Set(), false, resolve);
    assert.equal(binding.uri, common);
    const weight = header.indexOf('weight');
    assert.deepEqual(binding.fields.map(({name, start, end}) => ({name, start, end})),
        [{name: 'weight', start: weight, end: weight + 'weight'.length}]);

    const issues = hlslNumericIssues([active], active, [active, shared], new Set(), resolve);
    assert.deepEqual(issues.map(issue => [issue.code, text.slice(issue.start, issue.end)]).sort(),
        [['hlsl-assignment-shape', 'narrow'], ['hlsl-invalid-swizzle', 'z']]);
});
