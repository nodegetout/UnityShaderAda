const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');
const {bestHlslOverloads} = require('../out/hlslOverloadResolution');

function candidate(name, ...parameters) {
    return {name, parameters: parameters.map(value => typeof value === 'string' ? {type: value, hasDefault: false} : value)};
}

test('selects exact types and permits a uniquely compatible input with omitted defaults', () => {
    const scalar = candidate('scalar', 'float');
    const vector = candidate('vector', 'float2');
    const uint = candidate('uint', 'uint');
    assert.deepEqual(bestHlslOverloads([scalar, vector, uint], ['float2']), [vector]);
    assert.deepEqual(bestHlslOverloads([scalar, vector, uint], ['float']), [scalar]);
    assert.deepEqual(bestHlslOverloads([scalar, vector, uint], ['uint']), [uint]);

    const optional = candidate('optional', 'float', {type: 'float2', hasDefault: true});
    const mandatory = candidate('mandatory', 'float', 'float2');
    assert.deepEqual(bestHlslOverloads([mandatory, optional], ['float']), [optional]);
    assert.deepEqual(bestHlslOverloads([mandatory, optional], ['int']), [optional]);
});

test('preserves unknown and equally ranked candidates and does not guess writable argument binding', () => {
    const first = candidate('first', 'float', 'uint');
    const second = candidate('second', 'uint', 'float');
    assert.deepEqual(bestHlslOverloads([first, second], [undefined, undefined]), [first, second]);
    assert.deepEqual(bestHlslOverloads([first, second], ['float', 'float']), [first, second]);

    const copy = candidate('copy', 'float');
    const output = candidate('output', {type: 'float', hasDefault: false, qualifier: 'out'});
    const inputOutput = candidate('both', {type: 'float', hasDefault: false, qualifier: 'inout'});
    const chosen = bestHlslOverloads([copy, output, inputOutput], ['float']);
    assert.notDeepEqual(chosen, [output]);
    assert.notDeepEqual(chosen, [inputOutput]);
});

test('matches observed Metal ranking for broadcast, numeric conversion and truncation', () => {
    for (const [actual, winnerType, otherType] of [
        ['int', 'int2', 'float'], ['float', 'float2', 'uint'],
        ['int', 'uint', 'float'], ['float4', 'uint4', 'float2'],
        ['int4', 'float4', 'float3'], ['int4', 'float4', 'int3'],
        ['int4', 'int2', 'float3'], ['int4', 'uint3', 'float3'],
        ['float3', 'float', 'int2'], ['int', 'int3', 'float']
    ]) {
        const winner = candidate('winner', winnerType);
        const other = candidate('other', otherType);
        assert.deepEqual(bestHlslOverloads([other, winner], [actual]), [winner], actual);
        assert.deepEqual(bestHlslOverloads([winner, other], [actual]), [winner], actual);
    }
    const allowable = candidate('truncate', 'float2');
    assert.deepEqual(bestHlslOverloads([allowable], ['float4']), [allowable]);
    assert.deepEqual(bestHlslOverloads([candidate('widen', 'float4')], ['float2']), []);
    assert.deepEqual(bestHlslOverloads([candidate('larger', 'int4'), candidate('sameBase', 'float4')], ['float3']), []);
    const signed = candidate('signed', 'int3');
    const unsigned = candidate('unsigned', 'uint3');
    assert.deepEqual(bestHlslOverloads([signed, unsigned], ['float']), [signed, unsigned]);
});

test('indexes absolute and relative qualified calls without confusing same-named functions', async () => {
    const root = path.resolve('fixture', 'Assets');
    const header = path.join(root, 'Names.hlsl');
    const main = path.join(root, 'Main.compute');
    const headerText = [
        '// 🎨 physical UTF-16 offsets',
        'namespace Outer {',
        '    namespace Tone {',
        '        float Shade(float value) { return value + 1; }',
        '        float Shade(float2 value) { return value.x + 2; }',
        '    }',
        '    float ViaRelative() { return Tone::Shade(float2(1, 2)); }',
        '}',
        'namespace Tone { float Shade(float value) { return value + 9; } }'
    ].join('\r\n');
    const mainText = '#include "Names.hlsl"\r\n' +
        'float Use() { return ::Outer::Tone::Shade(float(1)) + ::Tone::Shade(float(2)); }\r\n';
    const sources = new Map([[header, headerText], [main, mainText]]);
    const inputs = {
        programs: hlslPrograms(main, mainText),
        async read(file) { const text = sources.get(file); return text === undefined ? undefined : {file, text, version: null}; },
        async resolve(from, specifier) {
            const file = path.resolve(path.dirname(from), specifier);
            return sources.has(file) ? file : undefined;
        },
        cancelled: () => false,
        editorIncludes: false
    };
    for (const [file, marker, declaration] of [
        [header, 'Tone::Shade(float2(1, 2))', 'Shade(float2 value)'],
        [main, '::Outer::Tone::Shade(float(1))', 'Shade(float value) { return value + 1; }'],
        [main, '::Tone::Shade(float(2))', 'Shade(float value) { return value + 9; }']
    ]) {
        const text = sources.get(file);
        const start = text.indexOf(marker);
        assert.ok(start >= 0, marker);
        const offset = start + marker.indexOf('Shade') + 1;
        const selected = hlslFunctionSelection({text, offset: 0}, offset);
        assert.ok(selected, marker);
        const indexed = await indexHlslFunction(selected, file, inputs);
        assert.equal(indexed.ambiguous, false, marker);
        assert.equal(indexed.definition.source.file, header);
        assert.equal(indexed.definition.token.start, headerText.indexOf(declaration), marker);
        assert.equal(indexed.occurrences.filter(site => site.kind === 'call').length, 1, marker);
    }
});

test('keeps namespace-specific rename safety and visible prototype defaults', async () => {
    const file = path.resolve('fixture', 'Scopes.compute');
    function fixture(lines) {
        const text = lines.join('\n');
        return async (marker, newName) => {
            const offset = text.indexOf(marker) + marker.indexOf('Shade');
            const selected = hlslFunctionSelection({text, offset: 0}, offset + 1);
            if (!selected) return;
            return indexHlslFunction(selected, file, {
                programs: hlslPrograms(file, text),
                read: async name => name === file ? {file, text, version: null} : undefined,
                resolve: async () => undefined, cancelled: () => false, editorIncludes: false
            }, newName);
        };
    }
    const declarations = [
        'namespace ScopeA {',
        'float Shade(float value, float exposure = 1);',
        'float Shade(float value, float exposure) { return value * exposure; }',
        '}',
        'namespace ScopeB {',
        'float Shade(float value) { return value; }',
        'float Shade(uint value) { return value; }',
        '}'
    ];
    const ambiguity = 'float Other() { return ScopeB::Shade(UnknownArgument); }';
    const ordinary = 'float Read() { return ScopeA::Shade(float(1)); }';
    const good = fixture([...declarations, ambiguity, ordinary]);
    const result = await good('ScopeA::Shade(float(1))', 'ShadeRenamed');
    assert.equal(result.ambiguous, false);
    assert.equal(result.definition.token.parameters[1].hasDefault, false);
    assert.deepEqual(result.occurrences.map(({kind}) => kind), ['declaration', 'declaration', 'call']);
    assert.ok(result.safe && !result.conflict);

    const macro = fixture(['#define ACTIVE_SCOPE ScopeA', ...declarations, ordinary,
        'float ViaMacro() { return ACTIVE_SCOPE::Shade(float(2)); }']);
    assert.equal(await macro('ACTIVE_SCOPE::Shade(float(2))'), undefined);
    const affected = await macro('ScopeA::Shade(float(1))', 'ShadeRenamed');
    assert.ok(!affected?.safe);
});
