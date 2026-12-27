const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {analyzePreprocessor} = require('../out/preprocessor');
const {analyzeVariant} = require('../out/variantAnalysis');

async function check(definitions, expression, expected, eol = '\n') {
    const text = [...definitions, '#if ' + expression, 'float matches;', '#else', 'float doesNotMatch;', '#endif'].join(eol);
    const result = await analyzePreprocessor(text, new Map());
    assert.equal(result.complete, true, expression);
    assert.equal(result.text.length, text.length, expression);
    for (const [name, visible] of [['float matches;', expected !== false], ['float doesNotMatch;', expected !== true]]) {
        assert.equal(result.text.indexOf(name), visible ? text.indexOf(name) : -1, expression + ' ' + name);
    }
    if (expected === undefined) {
        assert.deepEqual(result.inactiveDirectives, [], expression);
        assert.deepEqual(result.uncertain.map(({start, end}) => text.slice(start, end)), [
            'float matches;' + eol, 'float doesNotMatch;' + eol
        ], expression);
    } else {
        assert.deepEqual(result.inactiveDirectives, [text.indexOf(expected ? '#else' : '#if')], expression);
    }
}

test('expands fixed-arity arithmetic, logical, and zero-argument macros', async () => {
    const definitions = [
        '#define COMBINE(x, y) (((x) << 1) + (y))',
        '#define READY(a,b) ((a) > 1 && (b) != 0)',
        '#define ZERO() 0',
        '#define SEVEN() 7',
        '#define X (4)'
    ];
    await check(definitions, 'COMBINE(3, 2) == 8 && READY(2, SEVEN()) && !ZERO() && X == 4', true);
    await check(definitions, 'COMBINE(3, 2) == 3 || READY(1, SEVEN()) || ZERO()', false);
    await check(definitions, 'defined(READY) && defined ZERO && !READY && X == 4', true);
    await check(definitions, 'READY', false);
});

test('rescans aliases and fully expands nested arguments before substituting with source precedence', async () => {
    const definitions = [
        '#define ID(x) x',
        '#define RAW(x) x * 2',
        '#define GROUPED(x) (x) * 2',
        '#define PAIR(x,y) ((x) + (y))',
        '#define CALL ID',
        '#define TO_CALL() CALL'
    ];
    await check(definitions, 'ID(ID(3)) == 3 && PAIR(ID(3), ID(ID(4))) == 7', true);
    await check(definitions, 'CALL(3) == 3 && TO_CALL()(4) == 4', true);
    await check(definitions, 'RAW(1 + 2) == 5 && GROUPED(1 + 2) == 6', true);
    await check(definitions, '3 * ID(1 + 2) == 5 && 3 * ID((1 + 2)) == 9', true);
});

test('keeps CRLF and source positions through continued macro definitions and expressions', async () => {
    const definitions = [
        '// 🎨 offsets stay UTF-16',
        '#define TEST(a, \\',
        '    b) ( /* explanation */ (a) > 0 && \\',
        '         (b) == 2 )',
        '#define SECOND() \\',
        '    2'
    ];
    await check(definitions, 'TEST(1, \\\r\n SECOND())', true, '\r\n');
    await check(definitions, 'TEST(0, \\\r\n SECOND())', false, '\r\n');
});

test('keeps both branches for recursive, unsupported, and wrong-arity calls', async () => {
    const cases = [
        [['#define AGAIN(x) AGAIN(x)'], 'AGAIN(1)'],
        [['#define A(x) B(x)', '#define B(x) A(x)'], 'A(1)'],
        [['#define A B', '#define B A'], 'A'],
        [['#define PASTE(a,b) a ## b'], 'PASTE(1, 2) == 12'],
        [['#define STRINGIFY(a) #a'], 'STRINGIFY(a)'],
        [['#define FORWARD(...) __VA_ARGS__'], 'FORWARD(1)'],
        [['#define HEAD(x, ...) x'], 'HEAD(1, 0)'],
        [['#define CHOOSE(x,y) ((x) + (y))'], 'CHOOSE(1)'],
        [['#define ZERO() 0'], 'ZERO(1)'],
        [['#define CHOOSE(x,y) ((x) + (y))'], 'CHOOSE(1,,3)']
    ];
    for (const [definitions, expression] of cases) await check(definitions, expression, undefined);
});

test('applies included function macros to following branches under each selected program context', async () => {
    const root = path.resolve('fixture', 'Example.compute');
    const include = path.resolve('fixture', 'Check.hlsl');
    const source = [
        '#include "Check.hlsl"',
        '#if SELECTED(TEST_VALUE())',
        'float activeValue;',
        '#else',
        'float fallbackValue;',
        '#endif'
    ].join('\r\n');
    const definitions = [
        '#define SELECTED(x) ((x) == 3)',
        '#if FEATURE',
        '#define TEST_VALUE() 3',
        '#else',
        '#define TEST_VALUE() 2',
        '#endif'
    ].join('\r\n');
    const files = new Map([[root, source], [include, definitions]]);
    const run = initial => analyzeVariant({file: root, segments: [{offset: 0, text: source}]}, root, 0, initial,
        async file => files.get(file), async () => include, () => false);
    const enabled = await run(new Map([['FEATURE', '1']]));
    const disabled = await run(new Map());
    assert.equal(enabled.complete, true);
    assert.equal(disabled.complete, true);
    assert.match(enabled.active.segments[0].text, /float activeValue;/);
    assert.doesNotMatch(enabled.active.segments[0].text, /float fallbackValue;/);
    assert.match(disabled.active.segments[0].text, /float fallbackValue;/);
    assert.doesNotMatch(disabled.active.segments[0].text, /float activeValue;/);
});
