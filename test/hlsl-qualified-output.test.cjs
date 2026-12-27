const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslSignatureArguments} = require('../out/hlslSignatureArgument');
const {hlslFunctionSelection, hlslPrograms, indexHlslFunction} = require('../out/hlslFunctionIndex');

test('proves only writable numeric locals and nonrepeating swizzles', () => {
    const expressions = [
        ['local', 'float2'], ['vectorValue.yx', 'float2'],
        ['vectorValue.xx', undefined], ['frozen', undefined], ['1.0f', undefined],
        ['(float2)local', undefined], ['float2(0, 0)', undefined], ['MACRO(local)', undefined]
    ];
    const text = ['// 🎨', 'void Run(float2 local, float4 vectorValue) {', '    const float2 frozen = local;',
        ...expressions.map(([expression]) => '    Use(' + expression + ');'), '}'].join('\r\n');
    const offset = 83;
    const arguments_ = hlslSignatureArguments({text, offset}, new Set(['MACRO']));
    for (const [expression, expected] of expressions) {
        const start = offset + text.indexOf('Use(' + expression + ')') + 'Use('.length;
        assert.equal(arguments_.writableType({start, end: start + expression.length}), expected, expression);
    }
});

function fixture(qualifier, badArgument) {
    const file = path.resolve('fixture', 'Writable.compute');
    const text = [
        'namespace Tone {',
        'float Mix(' + qualifier + ' float2 value) { value = float2(1,2); return 0; }',
        'float Mix(' + qualifier + ' float4 value) { value = float4(1,2,3,4); return 0; }',
        '}',
        'void Run(float2 local, float4 wide) {',
        '    const float2 frozen = local;',
        '    Tone::Mix(local);',
        '    ::Tone::Mix(wide.yx);',
        ...(badArgument === undefined ? [] : ['    Tone::Mix(' + badArgument + ');']),
        '}'
    ].join('\n');
    return async marker => {
        const selected = hlslFunctionSelection({text, offset: 0}, text.indexOf(marker) + marker.indexOf('Mix') + 1);
        assert.ok(selected, marker);
        return indexHlslFunction(selected, file, {
            programs: hlslPrograms(file, text),
            async read(name) { return name === file ? {file, text, version: 1} : undefined; },
            resolve: async () => undefined, cancelled: () => false, editorIncludes: false
        }, 'MixRenamed');
    };
}

test('indexes exact writable out and inout calls and offers a safe rename', async () => {
    for (const qualifier of ['out', 'inout']) {
        const lookup = fixture(qualifier);
        const local = await lookup('Tone::Mix(local)');
        const swizzle = await lookup('::Tone::Mix(wide.yx)');
        for (const result of [local, swizzle]) {
            assert.equal(result.definition.token.parameters[0].type, 'float2');
            assert.equal(result.definition.token.parameters[0].qualifier, qualifier);
            assert.ok(result.safe && !result.conflict);
            assert.deepEqual(result.occurrences.map(site => site.kind), ['declaration', 'call', 'call']);
        }
    }
});

test('does not safely rename output bindings that may depend on invalid or unknown writeback', async () => {
    for (const expression of ['float2(0, 0)', 'frozen', 'wide.xx']) {
        const lookup = fixture('out', expression);
        const result = await lookup('Mix(out float2');
        assert.ok(!result?.safe, expression);
    }
    const lookup = fixture('inout', 'wide.xyz');
    const result = await lookup('Mix(inout float2');
    assert.ok(!result?.safe, 'cross-size writeback');
});
