const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {analyzePreprocessor, unknownMacro} = require('../out/preprocessor');
const {shaderPasses} = require('../out/passContexts');
const {analyzeVariant} = require('../out/variantAnalysis');

test('resolves definite quoted object and fixed-arity macro paths at their physical directive offsets', async () => {
    const source = [
        '// 🎨 UTF-16 CRLF offsets',
        '#define PRIMARY "Shared Dir/Lighting.hlsl"',
        '#define ALIAS PRIMARY',
        '#define KEEP(x) x',
        '/* # decoy */ #include ALIAS',
        '#include KEEP(\\',
        '    "Second.hlsl")',
        '#if FIRST_SEEN == 1 && SECOND_SEEN == 2',
        'float active;',
        '#else',
        'float inactive;',
        '#endif'
    ].join('\r\n');
    const calls = [];
    const result = await analyzePreprocessor(source, new Map(), async (name, offset, macros, pragmas, operand) => {
        calls.push({name, offset, pragmas, operand, raw: source.slice(operand.start, operand.end)});
        if (name === 'Shared Dir/Lighting.hlsl')
            return new Map([...macros, ['FIRST_SEEN', '1']]);
        assert.equal(macros.get('FIRST_SEEN'), '1');
        return new Map([...macros, ['SECOND_SEEN', '2']]);
    });
    const secondOperand = ['KEEP(\\', '    "Second.hlsl")'].join('\r\n');
    assert.deepEqual(calls, [
        {name: 'Shared Dir/Lighting.hlsl', offset: source.indexOf('#include ALIAS'), pragmas: false,
            operand: {start: source.lastIndexOf('ALIAS'), end: source.lastIndexOf('ALIAS') + 'ALIAS'.length}, raw: 'ALIAS'},
        {name: 'Second.hlsl', offset: source.indexOf('#include KEEP'), pragmas: false,
            operand: {start: source.indexOf(secondOperand), end: source.indexOf(secondOperand) + secondOperand.length},
            raw: secondOperand}
    ]);
    assert.equal(result.complete, true);
    assert.equal(result.text.length, source.length);
    assert.equal(result.text.indexOf('float active;'), source.indexOf('float active;'));
    assert.doesNotMatch(result.text, /float inactive;/);
});

test('uses raw stringification operands directly and expands through a forwarding macro', async () => {
    const source = [
        '#define NAME Lighting',
        '#define RAW(x) #x',
        '#define STRING(x) RAW(x)',
        '#include RAW(NAME.hlsl)',
        '#include STRING(NAME.hlsl)'
    ].join('\n');
    const names = [];
    const result = await analyzePreprocessor(source, new Map(), async (name, _offset, macros) => {
        names.push(name);
        return macros;
    });
    assert.equal(result.complete, true);
    assert.deepEqual(names, ['NAME.hlsl', 'Lighting.hlsl']);
});

test('resolves nested computed includes in variant analysis and keeps macros available to the caller', async () => {
    const dir = path.resolve('fixture');
    const root = path.join(dir, 'Main.shader');
    const outer = path.join(dir, 'Shared Dir', 'Outer.hlsl');
    const inner = path.join(dir, 'Shared Dir', 'Inner.hlsl');
    const source = [
        'Shader "Fixture/Computed" { SubShader { Pass {',
        '// 🎨',
        'HLSLPROGRAM',
        '#define OUTER "Shared Dir/Outer.hlsl"',
        '#include OUTER',
        '#if RESULT == 3',
        'float selected;',
        '#else',
        'float notSelected;',
        '#endif',
        'ENDHLSL',
        '} } }'
    ].join('\r\n');
    const files = new Map([
        [root, source],
        [outer, ['#define RAW(x) #x', '#define STR(x) RAW(x)', '#define INNER Inner.hlsl',
            '#include STR(INNER)', '#define RESULT INNER_VALUE'].join('\r\n')],
        [inner, '#define INNER_VALUE 3\r\n']
    ]);
    const resolutions = [];
    const result = await analyzeVariant(shaderPasses(root, source)[0], root, source.indexOf('#include OUTER'), new Map(),
        async file => files.get(file), async (from, specifier) => {
            resolutions.push([from, specifier]);
            const file = path.resolve(path.dirname(from), specifier);
            return files.has(file) ? [path.dirname(file), 'unused', '..', path.basename(file)].join(path.sep) : undefined;
        }, () => false);
    assert.equal(result.complete, true);
    assert.deepEqual(resolutions, [[root, 'Shared Dir/Outer.hlsl'], [outer, 'Inner.hlsl']]);
    const outerStart = source.lastIndexOf('OUTER');
    const innerStart = files.get(outer).indexOf('STR(INNER)');
    assert.deepEqual(result.active.computedIncludes, [{start: outerStart, end: outerStart + 'OUTER'.length, target: outer}]);
    assert.deepEqual(result.sources.find(item => item.file === outer).computedIncludes,
        [{start: innerStart, end: innerStart + 'STR(INNER)'.length, target: inner}]);
    assert.match(result.active.segments[0].text, /float selected;/);
    assert.doesNotMatch(result.active.segments[0].text, /float notSelected;/);
});

test('defers unknown, malformed, conditional, and pragma-aware computed paths', async () => {
    const cases = [
        ['#include UNKNOWN', new Map([['UNKNOWN', unknownMacro]]), false],
        ['#define HEADER "A.hlsl" "B.hlsl"\n#include HEADER', new Map(), false],
        ['#define HEADER 123\n#include HEADER', new Map(), false],
        ['#define HEADER(x) x\n#include HEADER("A.hlsl", "B.hlsl")', new Map(), false],
        ['#define HEADER "A.hlsl"\n#if MAYBE\n#include HEADER\n#endif', new Map([['MAYBE', unknownMacro]]), false],
        ['#define HEADER "A.hlsl"\n#if 0\n#include HEADER\n#endif', new Map(), true],
        ['#define HEADER "A.hlsl"\n#include_with_pragmas HEADER', new Map(), false]
    ];
    for (const [source, macros, complete] of cases) {
        const result = await analyzePreprocessor(source, macros, async name => assert.fail('Unexpected include: ' + name));
        assert.equal(result.complete, complete, source);
    }
});

test('does not evaluate stringification as a numeric preprocessor condition', async () => {
    const source = '#define RAW(x) #x\n#if RAW(1)\nfloat first;\n#else\nfloat second;\n#endif';
    const result = await analyzePreprocessor(source, new Map());
    assert.equal(result.complete, true);
    assert.match(result.text, /float first;/);
    assert.match(result.text, /float second;/);
    assert.deepEqual(result.inactiveDirectives, []);
});
