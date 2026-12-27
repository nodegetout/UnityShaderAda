const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {analyzePreprocessor, unknownMacro} = require('../out/preprocessor');
const {analyzeVariant} = require('../out/variantAnalysis');

async function branch(definitions, expression, truth, macros = new Map()) {
    const source = ['// 🎨', ...definitions, '#if ' + expression, 'float accepted;', '#else',
        'float rejected;', '#endif'].join('\r\n');
    const result = await analyzePreprocessor(source, macros);
    assert.equal(result.complete, true, expression);
    assert.equal(result.text.length, source.length, expression);
    assert.equal(result.text.indexOf('float accepted;'), truth === false ? -1 : source.indexOf('float accepted;'), expression);
    assert.equal(result.text.indexOf('float rejected;'), truth === true ? -1 : source.indexOf('float rejected;'), expression);
    assert.deepEqual(result.inactiveDirectives, truth === undefined ? [] : [source.indexOf(truth ? '#else' : '#if')], expression);
}

test('pre-expands paste operands in both direct and forwarding Unity macros', async () => {
    const definitions = [
        '#define JOIN(a,b) a ## b',
        '#define EXPAND_JOIN(a,b) JOIN(a,b)',
        '#define FIRST left',
        '#define SECOND right',
        '#define FIRSTSECOND 12',
        '#define leftright 34',
        '#define LITERALEXPANDED 29',
        '#define END EXPANDED'
    ];
    await branch(definitions, 'JOIN(FIRST, SECOND) == 34 && EXPAND_JOIN(FIRST, SECOND) == 34', true);
    await branch(definitions, 'JOIN(FIRST, SECOND) == 12 || EXPAND_JOIN(FIRST, SECOND) == 12', false);
    await branch(definitions, 'JOIN(LITERAL, END) == 29', true);
});

test('rescans pasted identifiers, invokes pasted function names and forms integer tokens', async () => {
    const definitions = [
        '#define JOIN(a,b) a ## b',
        '#define VALUE_LIMIT 9',
        '#define OP_ADD(x) ((x) + 1)'
    ];
    await branch(definitions, 'JOIN(VALUE_, LIMIT) == 9 && JOIN(OP_, ADD)(5) == 6', true);
    await branch(definitions, 'JOIN(1, 2) == 12 && JOIN(12, 34) == 1234', true);
    await branch(definitions, 'JOIN(1, 2) == 3', false);
    await branch(definitions, 'JOIN(1 + 2, 0 * 2) == 41', true);
    await branch(definitions, 'JOIN(, 12) == 12 && JOIN(34, ) == 34', true);
});

test('does not resolve a pasted name when an operand macro is unknown', async () => {
    const definitions = ['#define JOIN(a,b) a ## b', '#define MAYBE_FLAG 1'];
    await branch(definitions, 'JOIN(MAYBE, _FLAG)', undefined, new Map([['MAYBE', unknownMacro]]));
    await branch(definitions, 'JOIN(MAYBE, _FLAG)', true);
});

test('retains both branches for invalid concatenation, dangling operators and wrong arity', async () => {
    const definitions = [
        '#define JOIN(a,b) a ## b',
        '#define BAD_BEGIN(a) ## a',
        '#define BAD_END(a) a ##'
    ];
    for (const expression of ['JOIN(+, *)', 'JOIN(+, +)', 'BAD_BEGIN(1)', 'BAD_END(1)', 'JOIN(1)', 'JOIN(1, 2, 3)'])
        await branch(definitions, expression, undefined);
});

test('expands a continued macro from a shared include without altering physical CRLF offsets', async () => {
    const root = path.resolve('fixture', 'Target.compute');
    const shared = path.resolve('fixture', 'Compiler.hlsl');
    const source = [
        '// 🎨',
        '#include "Compiler.hlsl"',
        '#if JOIN(TARGET_, FEATURE) == 7 \\',
        '    && JOIN(1, 2) == 12',
        'float active;',
        '#else',
        'float inactive;',
        '#endif'
    ].join('\r\n');
    const definitions = [
        '#define TARGET_FEATURE 7',
        '#define JOIN(x,y) x \\',
        '    ## y'
    ].join('\r\n');
    const files = new Map([[root, source], [shared, definitions]]);
    const analysis = await analyzeVariant({file: root, segments: [{offset: 0, text: source}]}, root, 0, new Map(),
        async file => files.get(file), async (_from, name) => name === 'Compiler.hlsl' ? shared : undefined, () => false);
    assert.equal(analysis.complete, true);
    const evaluated = analysis.active.segments[0].text;
    assert.equal(evaluated.length, source.length);
    assert.equal(evaluated.indexOf('float active;'), source.indexOf('float active;'));
    assert.doesNotMatch(evaluated, /float inactive;/);
    assert.deepEqual(analysis.active.inactiveDirectives, [source.indexOf('#else')]);
});
